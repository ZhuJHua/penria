import { statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  PenriaConfig,
  PostgresConnectionInput,
  SetupProbeStatus,
  SetupTestConnectionInput,
  SetupTestConnectionResponse,
  SslMode,
} from "@penria/schema";
import { readMigrationFiles } from "drizzle-orm/migrator";
import type { Client } from "pg";
import { loadConfig } from "../config";
import {
  buildPostgresConnectionUrl,
  connectPgClientWithNegotiation,
  defaultPostgresMigrationsFolder,
  parsePostgresUrl,
} from "../db/postgres/client";
import { defaultMigrationsFolder } from "../db/sqlite/client";
import { SetupError } from "../errors";
import { probeRedis } from "../providers/cache/redis";
import { probeMeilisearch } from "../providers/search/meilisearch";
import { assertSafeSetupTarget, type DnsLookupFn } from "./ssrf";

const REQUIRED_PENRIA_TABLES = [
  "users",
  "accounts",
  "sessions",
  "posts",
  "site_settings",
  "media",
  "categories",
  "tags",
  "comments",
] as const;

const SHA256_HEX = /^[a-f0-9]{64}$/;

export interface ExistingSiteSummary {
  title: string;
  postCount: number;
  adminCount: number;
  pendingMigrations: number;
  hasTwoFactor: boolean;
}

export interface DbInspectionResult {
  ok: boolean;
  status: SetupProbeStatus;
  latencyMs: number;
  existingSite?: ExistingSiteSummary;
  detailCode?: string;
}

interface AppliedMigrationRow {
  hash: unknown;
  created_at: unknown;
  name?: unknown;
}

function matchAppliedMigrations(
  appliedRows: readonly AppliedMigrationRow[],
  migrationsFolder: string,
): { compatible: boolean; pendingMigrations: number } {
  const localMigrations = readMigrationFiles({ migrationsFolder });
  localMigrations.sort((a, b) =>
    a.folderMillis !== b.folderMillis
      ? a.folderMillis - b.folderMillis
      : (a.name ?? "").localeCompare(b.name ?? ""),
  );

  if (appliedRows.length === 0 || appliedRows.length > localMigrations.length) {
    return { compatible: false, pendingMigrations: 0 };
  }

  for (let i = 0; i < appliedRows.length; i++) {
    const dbRow = appliedRows[i]!;
    const local = localMigrations[i]!;
    const dbHash = typeof dbRow.hash === "string" ? dbRow.hash.trim() : "";
    if (!SHA256_HEX.test(dbHash) || dbHash !== local.hash) {
      return { compatible: false, pendingMigrations: 0 };
    }
    if (dbRow.name !== undefined && dbRow.name !== null && String(dbRow.name) !== local.name) {
      return { compatible: false, pendingMigrations: 0 };
    }
    if (dbRow.created_at !== undefined && dbRow.created_at !== null) {
      const dbMillis = Number(dbRow.created_at);
      if (!Number.isFinite(dbMillis) || dbMillis !== local.folderMillis) {
        return { compatible: false, pendingMigrations: 0 };
      }
    }
  }

  return { compatible: true, pendingMigrations: localMigrations.length - appliedRows.length };
}

function parseSiteTitle(raw: unknown): string {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return "Penria";
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (typeof parsed === "string" && parsed.trim()) return parsed.trim();
      } catch {}
    }
    return trimmed;
  }
  return "Penria";
}

function classifyExistingPenriaSite({
  userCount,
  adminCount,
  postCount,
  title,
  pendingMigrations,
  hasTwoFactor,
  latencyMs,
}: {
  userCount: number;
  adminCount: number;
  postCount: number;
  title: string;
  pendingMigrations: number;
  hasTwoFactor: boolean;
  latencyMs: number;
}): DbInspectionResult {
  if (adminCount > 0) {
    return {
      ok: true,
      status: "existing_penria_admin",
      latencyMs,
      existingSite: { title, postCount, adminCount, pendingMigrations, hasTwoFactor },
    };
  }
  if (userCount === 0) {
    return {
      ok: true,
      status: "existing_penria_no_users",
      latencyMs,
      existingSite: { title, postCount, adminCount: 0, pendingMigrations, hasTwoFactor: false },
    };
  }
  return { ok: false, status: "existing_penria_non_admin_users", latencyMs };
}

export function inspectSqliteDatabase(
  dbPath: string,
  migrationsFolder = defaultMigrationsFolder(),
): DbInspectionResult {
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  let sqlite: DatabaseSync | undefined;
  try {
    if (!statSync(dbPath, { throwIfNoEntry: false })) {
      return { ok: true, status: "empty", latencyMs: elapsed() };
    }
    sqlite = new DatabaseSync(dbPath, { readOnly: true });
    const tableRows = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as { name: string }[];
    const tableSet = new Set(tableRows.map((r) => r.name));
    if (tableSet.size === 0) {
      return { ok: true, status: "empty", latencyMs: elapsed() };
    }

    let migrationRows: AppliedMigrationRow[] = [];
    if (tableSet.has("__drizzle_migrations")) {
      const cols = sqlite.prepare("PRAGMA table_info(__drizzle_migrations)").all() as {
        name: string;
      }[];
      const hasName = cols.some((c) => c.name === "name");
      migrationRows = sqlite
        .prepare(
          `SELECT hash, created_at${hasName ? ", name" : ""} FROM __drizzle_migrations ORDER BY id ASC`,
        )
        .all() as unknown as AppliedMigrationRow[];
    }

    const appTables = [...tableSet].filter((name) => name !== "__drizzle_migrations");
    if (appTables.length === 0 && migrationRows.length === 0) {
      return { ok: true, status: "empty", latencyMs: elapsed() };
    }

    const hasAllCoreTables = REQUIRED_PENRIA_TABLES.every((t) => tableSet.has(t));
    const mig = matchAppliedMigrations(migrationRows, migrationsFolder);
    if (!hasAllCoreTables || !mig.compatible) {
      return { ok: false, status: "foreign_or_incompatible", latencyMs: elapsed() };
    }

    const userStats = sqlite
      .prepare(
        "SELECT count(*) AS total, sum(case when role = 'admin' then 1 else 0 end) AS admins FROM users",
      )
      .get() as { total: number; admins: number | null };
    const postStats = sqlite
      .prepare("SELECT count(*) AS total FROM posts WHERE status != 'deleted'")
      .get() as { total: number };
    const titleRow = sqlite
      .prepare("SELECT value_json FROM site_settings WHERE key = 'title' LIMIT 1")
      .get() as { value_json?: unknown } | undefined;

    const userCols = sqlite.prepare("PRAGMA table_info(users)").all() as { name: string }[];
    const hasTwoFactorCol = userCols.some((c) => c.name === "two_factor_enabled");
    const twoFactorRow = hasTwoFactorCol
      ? (sqlite
          .prepare("SELECT count(*) AS total FROM users WHERE two_factor_enabled = 1")
          .get() as { total: number })
      : { total: 0 };

    return classifyExistingPenriaSite({
      userCount: Number(userStats?.total ?? 0),
      adminCount: Number(userStats?.admins ?? 0),
      postCount: Number(postStats?.total ?? 0),
      title: parseSiteTitle(titleRow?.value_json),
      pendingMigrations: mig.pendingMigrations,
      hasTwoFactor: Number(twoFactorRow?.total ?? 0) > 0,
      latencyMs: elapsed(),
    });
  } catch {
    return { ok: false, status: "unreachable", latencyMs: elapsed() };
  } finally {
    try {
      sqlite?.close();
    } catch {}
  }
}

function classifyPgError(error: unknown): { status: SetupProbeStatus; detailCode?: string } {
  if (error instanceof SetupError) {
    return { status: error.code === "blocked_host" ? "blocked_host" : "invalid_config" };
  }
  const err = error as {
    code?: string;
    name?: string;
    message?: string;
    cause?: { code?: string; message?: string };
  };
  const code = err?.code ?? err?.cause?.code ?? "";
  const msg = String(err?.message ?? err?.cause?.message ?? "");

  if (
    err?.name === "AbortError" ||
    code === "ETIMEDOUT" ||
    code === "57014" ||
    /timeout|timed out/i.test(msg)
  ) {
    return { status: "timeout" };
  }
  if (code === "28P01" || code === "28000" || /password authentication failed/i.test(msg)) {
    return { status: "auth_failed" };
  }
  if (code === "42501" || /permission denied/i.test(msg)) {
    return { status: "permission_denied" };
  }
  if (code === "3D000") {
    return { status: "unreachable", detailCode: "database_not_found" };
  }
  return { status: "unreachable" };
}

async function readPgMigrationRows(client: Client): Promise<AppliedMigrationRow[]> {
  const migTableRes = await client.query<{
    drizzle_tbl: string | null;
    local_tbl: string | null;
  }>(
    "SELECT to_regclass('drizzle.__drizzle_migrations')::text AS drizzle_tbl, to_regclass('__drizzle_migrations')::text AS local_tbl",
  );
  const hasDrizzleSchemaTable = Boolean(migTableRes.rows[0]?.drizzle_tbl);
  const hasLocalMigTable = Boolean(migTableRes.rows[0]?.local_tbl);
  if (!hasDrizzleSchemaTable && !hasLocalMigTable) return [];

  const migSchema = hasDrizzleSchemaTable ? "drizzle" : null;
  const colCheck = migSchema
    ? await client.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'drizzle' AND table_name = '__drizzle_migrations'",
      )
    : await client.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = '__drizzle_migrations'",
      );
  const hasName = colCheck.rows.some((c) => c.column_name === "name");
  const tableRef = migSchema ? "drizzle.__drizzle_migrations" : "__drizzle_migrations";
  const rowsRes = await client.query<AppliedMigrationRow>(
    `SELECT hash, created_at${hasName ? ", name" : ""} FROM ${tableRef} ORDER BY id ASC`,
  );
  return rowsRes.rows;
}

export async function inspectPostgresDatabase(
  { url, migrationUrl, sslMode }: { url: string; migrationUrl?: string; sslMode?: SslMode },
  options: { timeoutMs?: number; migrationsFolder?: string } = {},
): Promise<DbInspectionResult> {
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const timeoutMs = options.timeoutMs ?? 5_000;
  const migrationsFolder = options.migrationsFolder ?? defaultPostgresMigrationsFolder();

  let runtimeClient: Client | undefined;
  let migrationClient: Client | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  try {
    parsePostgresUrl(url, sslMode);
    if (migrationUrl && migrationUrl !== url) {
      parsePostgresUrl(migrationUrl, sslMode);
    }

    const run = async (): Promise<DbInspectionResult> => {
      const runtimeConn = await connectPgClientWithNegotiation(url, sslMode, {
        connectionTimeoutMillis: timeoutMs,
        query_timeout: timeoutMs,
        statement_timeout: timeoutMs,
      });
      if (timedOut) {
        void runtimeConn.client.end().catch(() => {});
        throw new DOMException("PostgreSQL probe timed out", "AbortError");
      }
      runtimeClient = runtimeConn.client;

      const tablesRes = await runtimeClient.query<{ tablename: string }>(
        "SELECT tablename FROM pg_tables WHERE schemaname = current_schema()",
      );
      if (timedOut) {
        throw new DOMException("PostgreSQL probe timed out", "AbortError");
      }
      const tableSet = new Set(tablesRes.rows.map((r) => r.tablename));

      // When a dedicated migrationUrl is configured, read drizzle.__drizzle_migrations through it.
      let migrationRows: AppliedMigrationRow[];
      if (migrationUrl && migrationUrl !== url) {
        const migConn = await connectPgClientWithNegotiation(migrationUrl, sslMode, {
          connectionTimeoutMillis: timeoutMs,
          query_timeout: timeoutMs,
          statement_timeout: timeoutMs,
        });
        if (timedOut) {
          void migConn.client.end().catch(() => {});
          throw new DOMException("PostgreSQL probe timed out", "AbortError");
        }
        migrationClient = migConn.client;
        migrationRows = await readPgMigrationRows(migrationClient);
      } else {
        migrationRows = await readPgMigrationRows(runtimeClient);
      }

      const appTables = [...tableSet].filter((name) => name !== "__drizzle_migrations");
      if (appTables.length === 0 && migrationRows.length === 0) {
        return { ok: true, status: "empty", latencyMs: elapsed() };
      }

      const hasAllCoreTables = REQUIRED_PENRIA_TABLES.every((t) => tableSet.has(t));
      const mig = matchAppliedMigrations(migrationRows, migrationsFolder);
      if (!hasAllCoreTables || !mig.compatible) {
        return { ok: false, status: "foreign_or_incompatible", latencyMs: elapsed() };
      }

      const [userRes, postRes, titleRes, twoFactorColRes] = await Promise.all([
        runtimeClient.query<{ total: number; admins: number }>(
          "SELECT count(*)::int AS total, count(*) FILTER (WHERE role = 'admin')::int AS admins FROM users",
        ),
        runtimeClient.query<{ total: number }>(
          "SELECT count(*)::int AS total FROM posts WHERE status <> 'deleted'",
        ),
        runtimeClient.query<{ value_json: unknown }>(
          "SELECT value_json FROM site_settings WHERE key = 'title' LIMIT 1",
        ),
        runtimeClient.query<{ exists: boolean }>(
          "SELECT exists(SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'two_factor_enabled') AS exists",
        ),
      ]);

      let hasTwoFactor = false;
      if (twoFactorColRes.rows[0]?.exists) {
        const tfRes = await runtimeClient.query<{ total: number }>(
          "SELECT count(*)::int AS total FROM users WHERE two_factor_enabled = true",
        );
        hasTwoFactor = Number(tfRes.rows[0]?.total ?? 0) > 0;
      }

      return classifyExistingPenriaSite({
        userCount: Number(userRes.rows[0]?.total ?? 0),
        adminCount: Number(userRes.rows[0]?.admins ?? 0),
        postCount: Number(postRes.rows[0]?.total ?? 0),
        title: parseSiteTitle(titleRes.rows[0]?.value_json),
        pendingMigrations: mig.pendingMigrations,
        hasTwoFactor,
        latencyMs: elapsed(),
      });
    };

    const runPromise = run();
    // Silence late rejections if timeoutPromise settles first.
    void runPromise.catch(() => {});

    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new DOMException("PostgreSQL probe timed out", "AbortError"));
      }, timeoutMs);
    });

    return await Promise.race([runPromise, timeoutPromise]);
  } catch (error) {
    const classified = classifyPgError(error);
    return {
      ok: false,
      status: classified.status,
      latencyMs: elapsed(),
      ...(classified.detailCode ? { detailCode: classified.detailCode } : {}),
    };
  } finally {
    if (timer) clearTimeout(timer);
    await Promise.allSettled([
      migrationClient ? migrationClient.end() : Promise.resolve(),
      runtimeClient ? runtimeClient.end() : Promise.resolve(),
    ]);
  }
}

export function resolveSetupPostgresTarget(
  input: PostgresConnectionInput,
  configured: PenriaConfig["database"],
) {
  const target = buildPostgresConnectionUrl(input);
  if (configured.driver !== "postgres" || configured.url?.trim() !== target.url) return target;
  return {
    ...target,
    migrationUrl: configured.migrationUrl,
    sslMode: target.sslMode ?? configured.sslMode,
  };
}

export async function probeSetupService(
  input: SetupTestConnectionInput,
  options: {
    dataDir: string;
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
    lookup?: DnsLookupFn;
  },
): Promise<SetupTestConnectionResponse> {
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const env = options.env ?? process.env;
  const timeoutMs = options.timeoutMs ?? 5_000;

  const driverFor = (service: SetupTestConnectionInput["service"]) => {
    if (service === "database") {
      return input.service === "database" && input.config?.driver === "sqlite"
        ? "sqlite"
        : "postgres";
    }
    return service === "cache" ? "redis" : "meilisearch";
  };

  const fail = (
    service: SetupTestConnectionResponse["service"],
    driver: SetupTestConnectionResponse["driver"],
    status: SetupProbeStatus = "invalid_config",
  ): SetupTestConnectionResponse => ({
    ok: false,
    service,
    driver,
    status,
    latencyMs: elapsed(),
  });

  try {
    if (input.service === "database") {
      const inspectBuiltinSqlite = (): SetupTestConnectionResponse => ({
        service: "database",
        driver: "sqlite",
        ...inspectSqliteDatabase(join(options.dataDir, "penria.db"), defaultMigrationsFolder(env)),
      });

      let target: { url: string; migrationUrl?: string; sslMode?: SslMode };
      if (input.useEnv) {
        const cfg = loadConfig(options.dataDir, env);
        if (cfg.database.driver === "sqlite") return inspectBuiltinSqlite();
        if (cfg.database.driver !== "postgres" || !cfg.database.url) {
          return fail("database", "postgres");
        }
        target = {
          url: cfg.database.url,
          migrationUrl: cfg.database.migrationUrl,
          sslMode: cfg.database.sslMode,
        };
      } else if (input.config?.driver === "sqlite") {
        return inspectBuiltinSqlite();
      } else if (input.config) {
        target = resolveSetupPostgresTarget(
          input.config,
          loadConfig(options.dataDir, env).database,
        );
      } else {
        return fail("database", "postgres");
      }

      parsePostgresUrl(target.url, target.sslMode);
      await assertSafeSetupTarget(target.url, ["postgres:", "postgresql:"], {
        lookup: options.lookup,
      });
      if (target.migrationUrl) {
        parsePostgresUrl(target.migrationUrl, target.sslMode);
        await assertSafeSetupTarget(target.migrationUrl, ["postgres:", "postgresql:"], {
          lookup: options.lookup,
        });
      }
      const result = await inspectPostgresDatabase(target, {
        timeoutMs,
        migrationsFolder: defaultPostgresMigrationsFolder(env),
      });
      return { service: "database", driver: "postgres", ...result };
    }

    if (input.service === "cache") {
      let url: string | undefined;
      if (input.useEnv) {
        const cfg = loadConfig(options.dataDir, env);
        if (cfg.cache.driver !== "redis" || !cfg.cache.url) return fail("cache", "redis");
        url = cfg.cache.url;
      } else {
        url = input.config?.url;
      }
      if (!url) return fail("cache", "redis");

      await assertSafeSetupTarget(url, ["redis:", "rediss:"], { lookup: options.lookup });
      return { service: "cache", driver: "redis", ...(await probeRedis(url, timeoutMs)) };
    }

    let searchCfg: { url: string; apiKey?: string; indexName?: string } | undefined;
    if (input.useEnv) {
      const cfg = loadConfig(options.dataDir, env);
      if (cfg.search.driver !== "meilisearch" || !cfg.search.url) {
        return fail("search", "meilisearch");
      }
      searchCfg = {
        url: cfg.search.url,
        apiKey: cfg.search.apiKey,
        indexName: cfg.search.indexName,
      };
    } else if (input.config) {
      searchCfg = input.config;
    }

    if (!searchCfg?.url) return fail("search", "meilisearch");

    await assertSafeSetupTarget(searchCfg.url, ["http:", "https:"], { lookup: options.lookup });
    return {
      service: "search",
      driver: "meilisearch",
      ...(await probeMeilisearch(searchCfg, timeoutMs)),
    };
  } catch (error) {
    const status: SetupProbeStatus =
      error instanceof SetupError
        ? error.code === "blocked_host"
          ? "blocked_host"
          : error.code === "probe_failed"
            ? "unreachable"
            : "invalid_config"
        : "unreachable";
    return fail(input.service, driverFor(input.service), status);
  }
}
