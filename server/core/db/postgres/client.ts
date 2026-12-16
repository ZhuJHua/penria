import { existsSync } from "node:fs";
import { Socket } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Client, ClientConfig, Pool, PoolConfig } from "pg";
import type { PostgresConnectionInput, SslMode } from "../../../../shared/schema";
import { SetupError } from "../../errors";
import { createSafeLookup, type DnsLookupFn, safeSetupHost } from "../../setup/ssrf";

const DISALLOWED_PG_QUERY_PARAMS = new Set([
  "host",
  "hostaddr",
  "sslcert",
  "sslkey",
  "sslrootcert",
  "sslcrl",
  "sslpassword",
  "service",
  "passfile",
]);

export function defaultPostgresMigrationsFolder(env = process.env) {
  if (env.PENRIA_MIGRATIONS_ROOT) return join(env.PENRIA_MIGRATIONS_ROOT, "postgres");
  const fromSource = fileURLToPath(new URL("../../../../drizzle/postgres/", import.meta.url));
  if (existsSync(fromSource)) return fromSource;
  return join(process.cwd(), "drizzle", "postgres");
}

function normalizeUrlSslMode(raw: string | null): SslMode | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  if (
    v === "disable" ||
    v === "prefer" ||
    v === "require" ||
    v === "verify-ca" ||
    v === "verify-full"
  ) {
    return v;
  }
  throw new SetupError("invalid_config", 422, `Unsupported PostgreSQL sslmode: ${raw}`);
}

export function buildPostgresConnectionUrl(input: PostgresConnectionInput): {
  url: string;
  sslMode?: SslMode;
} {
  if ("url" in input) {
    return { url: input.url.trim(), sslMode: input.sslMode };
  }
  const rawHost = input.host;
  const host = rawHost.includes(":") && !rawHost.startsWith("[") ? `[${rawHost}]` : rawHost;
  const port = input.port ?? 5432;
  const user = encodeURIComponent(input.user.trim());
  const password = encodeURIComponent(input.password);
  const database = encodeURIComponent(input.database.trim());
  return {
    url: `postgresql://${user}:${password}@${host}:${port}/${database}`,
    sslMode: input.sslMode,
  };
}

export interface ParsedPgUrl {
  host: string;
  port: number;
  database: string;
  user?: string;
  password?: string;
  application_name?: string;
  sslMode?: SslMode;
}

// Parse PostgreSQL URLs strictly via WHATWG URL into an allowlisted pg config.
// Never forwards raw connection strings to pg-connection-string, blocking ?host= SSRF
// and ?sslcert=/?sslkey=/?sslrootcert=/?passfile= local file reads.
export function parsePostgresUrl(rawUrl: string, sslModeOverride?: SslMode): ParsedPgUrl {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new SetupError("invalid_config", 422, "Invalid PostgreSQL URL");
  }
  if ((parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") || !parsed.hostname) {
    throw new SetupError("invalid_config", 422, "Invalid PostgreSQL URL");
  }

  for (const key of parsed.searchParams.keys()) {
    if (DISALLOWED_PG_QUERY_PARAMS.has(key.toLowerCase())) {
      throw new SetupError(
        "invalid_config",
        422,
        `Disallowed PostgreSQL connection parameter: ${key}`,
      );
    }
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  const port = parsed.port ? Number(parsed.port) : 5432;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new SetupError("invalid_config", 422, "Invalid PostgreSQL port");
  }

  const rawDb = parsed.pathname.replace(/^\//, "");
  let database: string;
  let user: string | undefined;
  let password: string | undefined;
  try {
    database = rawDb ? decodeURIComponent(rawDb) : "";
    user = parsed.username ? decodeURIComponent(parsed.username) : undefined;
    password = parsed.password ? decodeURIComponent(parsed.password) : undefined;
  } catch {
    throw new SetupError("invalid_config", 422, "Invalid percent-encoding in PostgreSQL URL");
  }
  if (!database) {
    throw new SetupError("invalid_config", 422, "PostgreSQL database name is required");
  }

  const urlSslMode = normalizeUrlSslMode(parsed.searchParams.get("sslmode"));
  const applicationName = parsed.searchParams.get("application_name")?.trim() || undefined;

  return {
    host,
    port,
    database,
    ...(user !== undefined ? { user } : {}),
    ...(password !== undefined ? { password } : {}),
    ...(applicationName ? { application_name: applicationName } : {}),
    sslMode: sslModeOverride ?? urlSslMode,
  };
}

export function resolvePgSslConfig(sslMode?: SslMode): ClientConfig["ssl"] {
  if (sslMode === "disable") return false;
  if (sslMode === "require") return { rejectUnauthorized: false };
  if (sslMode === "verify-full") return { rejectUnauthorized: true };
  if (sslMode === "verify-ca") {
    return { rejectUnauthorized: true, checkServerIdentity: () => undefined };
  }
  return undefined;
}

export function isPgSslUnsupportedError(error: unknown): boolean {
  const err = error as { message?: string; code?: string };
  const msg = String(err?.message ?? "");
  return /does not support SSL|server does not support SSL|SSL is not supported/i.test(msg);
}

const SAFE_PG_SCHEMA_RE = /^[a-z_][a-z0-9_]{0,62}$/;

function assertSafePgSchema(schema: string): string {
  if (!SAFE_PG_SCHEMA_RE.test(schema)) {
    throw new SetupError("invalid_config", 422, `Invalid PostgreSQL schema name: ${schema}`);
  }
  return schema;
}

export function buildPgClientConfig(
  rawUrl: string,
  sslMode?: SslMode,
  options: {
    connectionTimeoutMillis?: number;
    lookup?: DnsLookupFn;
    query_timeout?: number;
    statement_timeout?: number;
    sslOverride?: ClientConfig["ssl"];
    searchPath?: string;
  } = {},
): ClientConfig {
  const parsed = parsePostgresUrl(rawUrl, sslMode);
  const ssl =
    options.sslOverride !== undefined ? options.sslOverride : resolvePgSslConfig(parsed.sslMode);
  const host = safeSetupHost(parsed.host);
  const searchPath = options.searchPath ? assertSafePgSchema(options.searchPath) : undefined;
  return {
    host,
    // pg calls stream.connect(port, host) and exposes no lookup option.
    stream: () => {
      const socket = new Socket();
      const connect = socket.connect.bind(socket);
      socket.connect = () =>
        connect({ host, port: parsed.port, lookup: createSafeLookup(options.lookup) });
      return socket;
    },
    port: parsed.port,
    database: parsed.database,
    ...(parsed.user !== undefined ? { user: parsed.user } : {}),
    ...(parsed.password !== undefined ? { password: parsed.password } : {}),
    ...(parsed.application_name ? { application_name: parsed.application_name } : {}),
    ...(ssl !== undefined ? { ssl } : {}),
    ...(searchPath ? { options: `-c search_path=${searchPath}` } : {}),
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5_000,
    ...(options.query_timeout !== undefined ? { query_timeout: options.query_timeout } : {}),
    ...(options.statement_timeout !== undefined
      ? { statement_timeout: options.statement_timeout }
      : {}),
  };
}

export function buildPgPoolConfig(
  rawUrl: string,
  sslMode?: SslMode,
  options: {
    max?: number;
    idleTimeoutMillis?: number;
    connectionTimeoutMillis?: number;
    sslOverride?: ClientConfig["ssl"];
    searchPath?: string;
  } = {},
): PoolConfig {
  const base = buildPgClientConfig(rawUrl, sslMode, options);
  return {
    ...base,
    max: options.max ?? 10,
    idleTimeoutMillis: options.idleTimeoutMillis ?? 30_000,
  };
}

export async function connectPgClientWithNegotiation(
  rawUrl: string,
  sslMode?: SslMode,
  options: {
    connectionTimeoutMillis?: number;
    lookup?: DnsLookupFn;
    query_timeout?: number;
    statement_timeout?: number;
    onError?: (error: Error) => void;
  } = {},
): Promise<{ client: Client; negotiatedSsl: ClientConfig["ssl"] }> {
  const parsed = parsePostgresUrl(rawUrl, sslMode);
  const effectiveSslMode = parsed.sslMode ?? "prefer";
  const { Client: PgClient } = await import("pg");

  const connectOnce = async (sslValue: ClientConfig["ssl"]) => {
    const client = new PgClient(
      buildPgClientConfig(rawUrl, sslMode, {
        ...options,
        sslOverride: sslValue,
      }),
    );
    // Attach error listener before connecting so unexpected server disconnects never crash Node.
    client.on("error", options.onError ?? (() => {}));
    try {
      await client.connect();
      return client;
    } catch (error) {
      try {
        await client.end();
      } catch {}
      throw error;
    }
  };

  if (effectiveSslMode === "prefer") {
    try {
      const tlsOpt: ClientConfig["ssl"] = { rejectUnauthorized: false };
      const client = await connectOnce(tlsOpt);
      return { client, negotiatedSsl: tlsOpt };
    } catch (error) {
      if (!isPgSslUnsupportedError(error)) throw error;
      const client = await connectOnce(false);
      return { client, negotiatedSsl: false };
    }
  }

  const fixedSsl = resolvePgSslConfig(effectiveSslMode);
  const client = await connectOnce(fixedSsl);
  return { client, negotiatedSsl: fixedSsl };
}

async function negotiatePoolSsl(
  rawUrl: string,
  sslMode?: SslMode,
  timeoutMs = 5_000,
): Promise<ClientConfig["ssl"]> {
  const parsed = parsePostgresUrl(rawUrl, sslMode);
  const effectiveSslMode = parsed.sslMode ?? "prefer";
  if (effectiveSslMode !== "prefer") {
    return resolvePgSslConfig(effectiveSslMode);
  }
  const { client, negotiatedSsl } = await connectPgClientWithNegotiation(rawUrl, sslMode, {
    connectionTimeoutMillis: timeoutMs,
  });
  try {
    return negotiatedSsl;
  } finally {
    try {
      await client.end();
    } catch {}
  }
}

export interface PenriaPostgresClient {
  readonly dialect: "postgres";
  readonly pool: Pool;
  readonly db: NodePgDatabase;
  migrate(migrationsFolder?: string, options?: { migrationsSchema?: string }): Promise<void>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

export type PenriaPostgresDatabase = NodePgDatabase;

export async function openPostgres({
  url,
  migrationUrl,
  sslMode,
  searchPath,
}: {
  url: string;
  migrationUrl?: string;
  sslMode?: SslMode;
  searchPath?: string;
}): Promise<PenriaPostgresClient> {
  const [{ Pool: PgPool }, { drizzle }, { migrate: runMigrate }] = await Promise.all([
    import("pg"),
    import("drizzle-orm/node-postgres"),
    import("drizzle-orm/node-postgres/migrator"),
  ]);

  const negotiatedSsl = await negotiatePoolSsl(url, sslMode);
  const pool = new PgPool(
    buildPgPoolConfig(url, sslMode, { sslOverride: negotiatedSsl, searchPath }),
  );
  pool.on("error", (error) => {
    console.error("PostgreSQL pool error", error);
  });
  const db = drizzle({ client: pool });

  return {
    dialect: "postgres",
    pool,
    db,
    async migrate(
      migrationsFolder = defaultPostgresMigrationsFolder(),
      options?: { migrationsSchema?: string },
    ) {
      const migrateConfig = {
        migrationsFolder,
        ...(options?.migrationsSchema
          ? { migrationsSchema: assertSafePgSchema(options.migrationsSchema) }
          : {}),
      };
      if (migrationUrl && migrationUrl !== url) {
        const migSsl = await negotiatePoolSsl(migrationUrl, sslMode);
        const migrationPool = new PgPool(
          buildPgPoolConfig(migrationUrl, sslMode, { max: 1, sslOverride: migSsl, searchPath }),
        );
        migrationPool.on("error", (error) => {
          console.error("PostgreSQL migration pool error", error);
        });
        try {
          await runMigrate(drizzle({ client: migrationPool }), migrateConfig);
        } finally {
          await migrationPool.end();
        }
        return;
      }
      await runMigrate(db, migrateConfig);
    },
    async ping() {
      try {
        const res = await pool.query<{ ok: number }>("SELECT 1 AS ok");
        return res.rows[0]?.ok === 1;
      } catch {
        return false;
      }
    },
    async close() {
      await pool.end();
    },
  };
}
