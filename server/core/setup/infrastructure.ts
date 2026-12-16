import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type {
  PenriaConfig,
  SetupCompleteInput,
  SetupProbeStatus,
  SslMode,
} from "../../../shared/schema";
import { ensureSecretFile } from "../bootstrap";
import { defaultPostgresMigrationsFolder } from "../db/postgres/client";
import { defaultMigrationsFolder } from "../db/sqlite/client";
import { SetupError } from "../errors";
import { probeRedis } from "../providers/cache/redis";
import { probeMeilisearch } from "../providers/search/meilisearch";
import {
  atomicWriteFileSync,
  type EnvLockState,
  type SetupConfigPatch,
  writeSecretFileAtomic,
  writeSetupConfigYaml,
} from "./config-writer";
import {
  type DbInspectionResult,
  inspectPostgresDatabase,
  inspectSqliteDatabase,
  resolveSetupPostgresTarget,
} from "./probe";
import type { DnsLookupFn } from "./ssrf";

export type ResolvedDatabaseTarget =
  | { driver: "sqlite" }
  | { driver: "postgres"; url: string; migrationUrl?: string; sslMode?: SslMode };

export type ResolvedCacheTarget = { driver: "memory" } | { driver: "redis"; url: string };

export type ResolvedSearchTarget =
  | { driver: "minisearch" }
  | { driver: "meilisearch"; url: string; apiKey?: string; indexName: string };

export interface ResolvedInfrastructureTargets {
  database: ResolvedDatabaseTarget;
  cache: ResolvedCacheTarget;
  search: ResolvedSearchTarget;
}

export function checkConnection(
  service: "database" | "cache" | "search",
  probe: { ok: boolean; status: SetupProbeStatus },
): void {
  if (probe.ok) return;
  if (probe.status === "blocked_host") {
    throw new SetupError("blocked_host", 403, "Target host is blocked by security policy");
  }
  if (probe.status === "invalid_config") {
    throw new SetupError("invalid_config", 422, "Invalid connection settings");
  }
  throw new SetupError("probe_failed", 502, "Connection check failed", {
    service,
    status: probe.status,
  });
}

export function readOptionalFile(filePath: string): string | null {
  try {
    return readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export function hasValidSecretFile(dataDir: string): boolean {
  const raw = readOptionalFile(join(dataDir, ".secret"));
  return Boolean(raw && raw.trim().length > 0);
}

export function restoreOptionalFile(filePath: string, previousContent: string | null): void {
  try {
    if (previousContent === null) {
      rmSync(filePath, { force: true });
    } else {
      atomicWriteFileSync(filePath, previousContent, 0o600);
    }
  } catch {}
}

function assertEnvLock(locked: boolean, driver: string, label: string): void {
  if (locked && driver !== "env") {
    throw new SetupError(
      "env_locked",
      409,
      `${label} configuration is locked by environment variables`,
    );
  }
  if (!locked && driver === "env") {
    throw new SetupError(
      "invalid_config",
      422,
      `${label} is not configured via environment variables`,
    );
  }
}

export function resolveInfrastructureTargets(
  input: SetupCompleteInput,
  envConfig: PenriaConfig,
  lockedByEnv: EnvLockState["lockedByEnv"],
): ResolvedInfrastructureTargets {
  assertEnvLock(lockedByEnv.database, input.infrastructure.database.driver, "Database");
  assertEnvLock(lockedByEnv.cache, input.infrastructure.cache.driver, "Cache");
  assertEnvLock(lockedByEnv.search, input.infrastructure.search.driver, "Search");
  if (lockedByEnv.authSecret && input.authSecret) {
    throw new SetupError("env_locked", 409, "AUTH_SECRET is locked by environment variables");
  }

  let database: ResolvedDatabaseTarget;
  if (input.infrastructure.database.driver === "env") {
    if (envConfig.database.driver === "postgres") {
      if (!envConfig.database.url) {
        throw new SetupError("invalid_config", 422, "PENRIA_DATABASE_URL is missing");
      }
      database = {
        driver: "postgres",
        url: envConfig.database.url,
        migrationUrl: envConfig.database.migrationUrl,
        sslMode: envConfig.database.sslMode,
      };
    } else {
      database = { driver: "sqlite" };
    }
  } else if (input.infrastructure.database.driver === "postgres") {
    database = {
      driver: "postgres",
      ...resolveSetupPostgresTarget(input.infrastructure.database, envConfig.database),
    };
  } else {
    database = { driver: "sqlite" };
  }

  let cache: ResolvedCacheTarget;
  if (input.infrastructure.cache.driver === "env") {
    if (envConfig.cache.driver === "redis") {
      if (!envConfig.cache.url) {
        throw new SetupError("invalid_config", 422, "PENRIA_CACHE_URL is missing");
      }
      cache = { driver: "redis", url: envConfig.cache.url };
    } else {
      cache = { driver: "memory" };
    }
  } else if (input.infrastructure.cache.driver === "redis") {
    cache = { driver: "redis", url: input.infrastructure.cache.url };
  } else {
    cache = { driver: "memory" };
  }

  let search: ResolvedSearchTarget;
  if (input.infrastructure.search.driver === "env") {
    if (envConfig.search.driver === "meilisearch") {
      if (!envConfig.search.url) {
        throw new SetupError("invalid_config", 422, "PENRIA_SEARCH_URL is missing");
      }
      search = {
        driver: "meilisearch",
        url: envConfig.search.url,
        apiKey: envConfig.search.apiKey,
        indexName: envConfig.search.indexName,
      };
    } else {
      search = { driver: "minisearch" };
    }
  } else if (input.infrastructure.search.driver === "meilisearch") {
    search = {
      driver: "meilisearch",
      url: input.infrastructure.search.url,
      apiKey: input.infrastructure.search.apiKey,
      indexName: input.infrastructure.search.indexName ?? "penria_posts",
    };
  } else {
    search = { driver: "minisearch" };
  }

  return { database, cache, search };
}

export async function probeExternalInfrastructure(
  targets: Pick<ResolvedInfrastructureTargets, "cache" | "search">,
  probeTimeoutMs: number,
  dnsLookup?: DnsLookupFn,
): Promise<void> {
  if (targets.cache.driver === "redis") {
    checkConnection("cache", await probeRedis(targets.cache.url, probeTimeoutMs, dnsLookup));
  }
  if (targets.search.driver === "meilisearch") {
    checkConnection("search", await probeMeilisearch(targets.search, probeTimeoutMs, dnsLookup));
  }
}

export function inspectDatabaseTarget(
  dbTarget: ResolvedDatabaseTarget,
  dataDir: string,
  env: NodeJS.ProcessEnv,
  probeTimeoutMs: number,
  dnsLookup?: DnsLookupFn,
): Promise<DbInspectionResult> {
  if (dbTarget.driver === "postgres") {
    return inspectPostgresDatabase(
      {
        url: dbTarget.url,
        migrationUrl: dbTarget.migrationUrl,
        sslMode: dbTarget.sslMode,
      },
      {
        lookup: dnsLookup,
        timeoutMs: probeTimeoutMs,
        migrationsFolder: defaultPostgresMigrationsFolder(env),
      },
    );
  }
  return Promise.resolve(
    inspectSqliteDatabase(join(dataDir, "penria.db"), defaultMigrationsFolder(env)),
  );
}

export interface ConfigPersistenceTransaction {
  persist(): string;
  rollback(): void;
}

export function createConfigPersistenceTransaction(params: {
  dataDir: string;
  env: NodeJS.ProcessEnv;
  envConfig: PenriaConfig;
  lockedByEnv: EnvLockState["lockedByEnv"];
  targets: ResolvedInfrastructureTargets;
  input: SetupCompleteInput;
  persistedBaseUrl?: string;
}): ConfigPersistenceTransaction {
  const { dataDir, env, envConfig, lockedByEnv, targets, input, persistedBaseUrl } = params;
  const configPath = join(dataDir, "penria.config.yaml");
  const secretPath = join(dataDir, ".secret");
  // Snapshot existing YAML & .secret for clean rollback if DB migration/claim fails before commit.
  const prevYaml = readOptionalFile(configPath);
  const prevSecret = readOptionalFile(secretPath);
  const existingYamlSecret = envConfig.auth.secret?.trim() || "";

  const configPatch: SetupConfigPatch = {
    ...(persistedBaseUrl ? { baseUrl: persistedBaseUrl } : {}),
    ...(targets.database.driver === "sqlite"
      ? { database: { driver: "sqlite" } }
      : {
          database: {
            driver: "postgres",
            url: targets.database.url,
            sslMode: targets.database.sslMode,
          },
        }),
    cache: targets.cache,
    search: targets.search,
    ...(input.site
      ? {
          site: {
            title: input.site.title,
            description: input.site.description,
            defaultLocale: input.site.defaultLocale,
          },
        }
      : {}),
    ...(!lockedByEnv.authSecret && input.authSecret ? { clearYamlAuthSecret: true } : {}),
  };

  let secretWritten = false;
  let yamlWritten = false;

  return {
    persist() {
      // Persist both files before claiming the DB so a committed setup can restart.
      let effectiveSecret: string;
      if (lockedByEnv.authSecret) {
        effectiveSecret = envConfig.auth.secret!;
      } else if (input.authSecret) {
        writeSecretFileAtomic(dataDir, input.authSecret);
        secretWritten = true;
        effectiveSecret = input.authSecret.trim();
      } else if (existingYamlSecret) {
        effectiveSecret = existingYamlSecret;
      } else {
        effectiveSecret = ensureSecretFile(secretPath, () => {
          secretWritten = true;
        });
      }
      writeSetupConfigYaml(dataDir, configPatch, env, () => {
        yamlWritten = true;
      });
      return effectiveSecret;
    },
    rollback() {
      if (yamlWritten) restoreOptionalFile(configPath, prevYaml);
      if (secretWritten) restoreOptionalFile(secretPath, prevSecret);
    },
  };
}
