import { timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  type PenriaConfig,
  type SetupCompleteInput,
  type SetupCompleteResponse,
  type SetupStateResponse,
  type SetupTestConnectionInput,
  type SetupTestConnectionResponse,
  type SslMode,
  setupCompleteSchema,
  setupTestConnectionSchema,
} from "@penria/schema";
import { createPenriaAuth } from "../auth";
import {
  type BootstrapOptions,
  bootstrapPenria,
  ensureSecretFile,
  type PenriaRuntime,
} from "../bootstrap";
import { loadConfig, resolveDataDir } from "../config";
import {
  defaultPostgresMigrationsFolder,
  openPostgres,
  parsePostgresUrl,
} from "../db/postgres/client";
import { createPostgresRepositories } from "../db/postgres/repositories";
import { defaultMigrationsFolder, openSqlite } from "../db/sqlite/client";
import { createSqliteRepositories } from "../db/sqlite/repositories";
import { SetupError } from "../errors";
import { probeRedis } from "../providers/cache/redis";
import { probeMeilisearch } from "../providers/search/meilisearch";
import type { SearchStatus } from "../providers/search/types";
import {
  atomicWriteFileSync,
  detectEnvLocks,
  type SetupConfigPatch,
  writeSecretFileAtomic,
  writeSetupConfigYaml,
} from "./config-writer";
import {
  inspectPostgresDatabase,
  inspectSqliteDatabase,
  probeSetupService,
  resolveSetupPostgresTarget,
} from "./probe";
import { assertSafeSetupTarget, type DnsLookupFn } from "./ssrf";

const PG_SETUP_LOCK_KEY = 7015200;
const MAX_CONCURRENT_PROBES = 3;

export interface PenriaHealthSnapshot {
  ok: boolean;
  db: boolean;
  migrationsReady: boolean;
  search: SearchStatus | "disabled";
  setupRequired: boolean;
  mode: "setup" | "active";
}

export interface PenriaHostOptions extends BootstrapOptions {
  dnsLookup?: DnsLookupFn;
  probeTimeoutMs?: number;
}

export interface PenriaHost {
  readonly dataDir: string;
  readonly tokenPath: string;
  getMode(): "setup" | "active";
  isSetupRequired(): boolean;
  getConfig(): PenriaConfig;
  getRuntime(): PenriaRuntime | null;
  requireRuntime(): PenriaRuntime;
  getSetupState(detectedBaseUrl?: string): SetupStateResponse;
  verifySetupToken(token: string): void;
  testConnection(rawInput: SetupTestConnectionInput): Promise<SetupTestConnectionResponse>;
  completeSetup(
    rawInput: SetupCompleteInput,
    context?: { fallbackBaseUrl?: string },
  ): Promise<{
    response: SetupCompleteResponse;
    runtime: PenriaRuntime;
  }>;
  health(): Promise<PenriaHealthSnapshot>;
  shutdown(): Promise<void>;
}

function readTokenSafe(tokenPath: string): string | null {
  try {
    const value = readFileSync(tokenPath, "utf8").trim();
    return value || null;
  } catch {
    return null;
  }
}

function compareToken(expected: string, provided: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(provided.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

function readOptionalFile(filePath: string): string | null {
  try {
    return readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function hasValidSecretFile(dataDir: string): boolean {
  const raw = readOptionalFile(join(dataDir, ".secret"));
  return Boolean(raw && raw.trim().length > 0);
}

function restoreOptionalFile(filePath: string, previousContent: string | null): void {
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

function assertSetupRequirements(
  reusedExisting: boolean,
  hasTwoFactor: boolean | undefined,
  hasSecretSource: boolean,
  input: SetupCompleteInput,
): void {
  if (reusedExisting && hasTwoFactor && !hasSecretSource) {
    throw new SetupError(
      "two_factor_secret_required",
      400,
      "This existing database has 2FA enabled. Provide the original AUTH_SECRET (or mount .secret / PENRIA_AUTH_SECRET) so existing 2FA secrets remain valid.",
    );
  }
  if (!reusedExisting) {
    if (!input.site) {
      throw new SetupError("site_required", 422, "Site settings are required");
    }
    if (!input.admin) {
      throw new SetupError("admin_required", 422, "Admin account details are required");
    }
  }
}

async function shouldBootActive(
  dataDir: string,
  env: NodeJS.ProcessEnv,
  probeTimeoutMs: number,
): Promise<boolean> {
  const { database, auth } = loadConfig(dataDir, env);
  if (database.driver === "postgres" && !database.url) {
    throw new SetupError("invalid_config", 503, "PostgreSQL requires a database URL");
  }
  const probe =
    database.driver === "sqlite"
      ? inspectSqliteDatabase(join(dataDir, "penria.db"), defaultMigrationsFolder(env))
      : await inspectPostgresDatabase(
          { url: database.url!, migrationUrl: database.migrationUrl, sslMode: database.sslMode },
          { timeoutMs: probeTimeoutMs, migrationsFolder: defaultPostgresMigrationsFolder(env) },
        );
  if (probe.status === "existing_penria_admin") {
    return (
      !probe.existingSite?.hasTwoFactor ||
      env.PENRIA_RESET_2FA === "true" ||
      Boolean(auth.secret?.trim()) ||
      hasValidSecretFile(dataDir)
    );
  }
  if (probe.status === "empty" || probe.status === "existing_penria_no_users") {
    return Boolean(env.PENRIA_ADMIN_EMAIL && env.PENRIA_ADMIN_PASSWORD);
  }
  throw new SetupError("probe_failed", 503, `Database startup check failed (${probe.status})`, {
    service: "database",
    status: probe.status,
  });
}

export async function createPenriaHost(options: PenriaHostOptions = {}): Promise<PenriaHost> {
  const env = options.env ?? process.env;
  const dataDir = options.dataDir ?? resolveDataDir(env);
  const tokenPath = join(dataDir, ".setup-token");
  const probeTimeoutMs = options.probeTimeoutMs ?? 5_000;

  let mode: "setup" | "active" = "setup";
  let runtime: PenriaRuntime | null = null;
  let commitInFlight = false;
  let activeProbes = 0;

  const bootActive = await shouldBootActive(dataDir, env, probeTimeoutMs);
  if (bootActive) {
    runtime = await bootstrapPenria({ ...options, dataDir, env });
    mode = "active";
  } else {
    // Setup-Only Mode: create dataDir and .setup-token (0600), NEVER create penria.db or start timers.
    mkdirSync(dataDir, { recursive: true });
    ensureSecretFile(tokenPath, () =>
      console.log(`Penria setup required. Read the one-time token from ${tokenPath}`),
    );
  }

  function assertSetupOpen() {
    if (mode !== "setup") {
      throw new SetupError("setup_closed", 403, "Setup is already completed");
    }
  }

  function verifySetupToken(token: string) {
    assertSetupOpen();
    const expected = readTokenSafe(tokenPath);
    if (!expected || !compareToken(expected, token)) {
      throw new SetupError("invalid_token", 401, "Invalid setup token");
    }
  }

  return {
    dataDir,
    tokenPath,
    getMode: () => mode,
    isSetupRequired: () => mode === "setup",
    getConfig: () => (runtime ? runtime.config : loadConfig(dataDir, env)),
    getRuntime: () => runtime,
    requireRuntime: () => {
      if (!runtime) {
        throw new SetupError("setup_closed", 503, "Penria setup has not completed yet");
      }
      return runtime;
    },
    getSetupState(detectedBaseUrl?: string): SetupStateResponse {
      const { lockedByEnv, envDrivers } = detectEnvLocks(env);
      const cfg = loadConfig(dataDir, env);
      const effectiveBaseUrl = lockedByEnv.baseUrl
        ? (env.PENRIA_BASE_URL ?? "http://localhost:3000")
        : (detectedBaseUrl ?? cfg.server.baseUrl);
      let existingTwoFactor: boolean | undefined;
      if (mode === "setup" && cfg.database.driver === "sqlite") {
        const sqlitePath = join(dataDir, "penria.db");
        if (existsSync(sqlitePath)) {
          const localProbe = inspectSqliteDatabase(sqlitePath, defaultMigrationsFolder(env));
          if (localProbe.existingSite) {
            existingTwoFactor = localProbe.existingSite.hasTwoFactor;
          }
        }
      }
      const existingAuthSecretPresent =
        lockedByEnv.authSecret || Boolean(cfg.auth.secret?.trim()) || hasValidSecretFile(dataDir);
      return {
        setupRequired: mode === "setup",
        tokenHintPath: tokenPath,
        detectedBaseUrl: effectiveBaseUrl,
        lockedByEnv,
        envDrivers,
        ...(existingTwoFactor !== undefined ? { existingTwoFactor } : {}),
        existingAuthSecretPresent,
      };
    },
    verifySetupToken,
    async testConnection(rawInput: SetupTestConnectionInput): Promise<SetupTestConnectionResponse> {
      const input = setupTestConnectionSchema.parse(rawInput);
      verifySetupToken(input.token);
      if (activeProbes >= MAX_CONCURRENT_PROBES) {
        throw new SetupError(
          "rate_limited",
          429,
          "Too many concurrent connection tests in progress",
          { retryAfter: 2, retryAfterSeconds: 2 },
        );
      }
      activeProbes++;
      try {
        return await probeSetupService(input, {
          dataDir,
          env,
          timeoutMs: probeTimeoutMs,
          lookup: options.dnsLookup,
        });
      } finally {
        activeProbes--;
      }
    },
    async completeSetup(rawInput: SetupCompleteInput, context?: { fallbackBaseUrl?: string }) {
      assertSetupOpen();
      if (commitInFlight) {
        throw new SetupError("setup_in_progress", 409, "Setup completion is already in progress");
      }
      commitInFlight = true;

      try {
        const input = setupCompleteSchema.parse(rawInput);
        verifySetupToken(input.token);

        const { lockedByEnv } = detectEnvLocks(env);
        const envConfig = loadConfig(dataDir, env);

        assertEnvLock(lockedByEnv.database, input.infrastructure.database.driver, "Database");
        assertEnvLock(lockedByEnv.cache, input.infrastructure.cache.driver, "Cache");
        assertEnvLock(lockedByEnv.search, input.infrastructure.search.driver, "Search");
        if (lockedByEnv.authSecret && input.authSecret) {
          throw new SetupError("env_locked", 409, "AUTH_SECRET is locked by environment variables");
        }

        let dbTarget:
          | { driver: "sqlite" }
          | { driver: "postgres"; url: string; migrationUrl?: string; sslMode?: SslMode };
        if (input.infrastructure.database.driver === "env") {
          if (envConfig.database.driver === "postgres") {
            if (!envConfig.database.url) {
              throw new SetupError("invalid_config", 422, "PENRIA_DATABASE_URL is missing");
            }
            dbTarget = {
              driver: "postgres",
              url: envConfig.database.url,
              migrationUrl: envConfig.database.migrationUrl,
              sslMode: envConfig.database.sslMode,
            };
          } else {
            dbTarget = { driver: "sqlite" };
          }
        } else if (input.infrastructure.database.driver === "postgres") {
          dbTarget = {
            driver: "postgres",
            ...resolveSetupPostgresTarget(input.infrastructure.database, envConfig.database),
          };
        } else {
          dbTarget = { driver: "sqlite" };
        }

        let cacheTarget: { driver: "memory" } | { driver: "redis"; url: string };
        if (input.infrastructure.cache.driver === "env") {
          if (envConfig.cache.driver === "redis") {
            if (!envConfig.cache.url) {
              throw new SetupError("invalid_config", 422, "PENRIA_CACHE_URL is missing");
            }
            cacheTarget = { driver: "redis", url: envConfig.cache.url };
          } else {
            cacheTarget = { driver: "memory" };
          }
        } else if (input.infrastructure.cache.driver === "redis") {
          cacheTarget = { driver: "redis", url: input.infrastructure.cache.url };
        } else {
          cacheTarget = { driver: "memory" };
        }

        let searchTarget:
          | { driver: "minisearch" }
          | { driver: "meilisearch"; url: string; apiKey?: string; indexName: string };
        if (input.infrastructure.search.driver === "env") {
          if (envConfig.search.driver === "meilisearch") {
            if (!envConfig.search.url) {
              throw new SetupError("invalid_config", 422, "PENRIA_SEARCH_URL is missing");
            }
            searchTarget = {
              driver: "meilisearch",
              url: envConfig.search.url,
              apiKey: envConfig.search.apiKey,
              indexName: envConfig.search.indexName,
            };
          } else {
            searchTarget = { driver: "minisearch" };
          }
        } else if (input.infrastructure.search.driver === "meilisearch") {
          searchTarget = {
            driver: "meilisearch",
            url: input.infrastructure.search.url,
            apiKey: input.infrastructure.search.apiKey,
            indexName: input.infrastructure.search.indexName ?? "penria_posts",
          };
        } else {
          searchTarget = { driver: "minisearch" };
        }

        if (dbTarget.driver === "postgres") {
          parsePostgresUrl(dbTarget.url, dbTarget.sslMode);
          await assertSafeSetupTarget(dbTarget.url, ["postgres:", "postgresql:"], {
            lookup: options.dnsLookup,
          });
          if (dbTarget.migrationUrl) {
            parsePostgresUrl(dbTarget.migrationUrl, dbTarget.sslMode);
            await assertSafeSetupTarget(dbTarget.migrationUrl, ["postgres:", "postgresql:"], {
              lookup: options.dnsLookup,
            });
          }
        }
        if (cacheTarget.driver === "redis") {
          await assertSafeSetupTarget(cacheTarget.url, ["redis:", "rediss:"], {
            lookup: options.dnsLookup,
          });
        }
        if (searchTarget.driver === "meilisearch") {
          await assertSafeSetupTarget(searchTarget.url, ["http:", "https:"], {
            lookup: options.dnsLookup,
          });
        }

        if (cacheTarget.driver === "redis") {
          const cacheProbe = await probeRedis(cacheTarget.url, probeTimeoutMs);
          if (!cacheProbe.ok) {
            throw new SetupError("probe_failed", 502, "Cache connection check failed", {
              service: "cache",
              status: cacheProbe.status,
            });
          }
        }
        if (searchTarget.driver === "meilisearch") {
          const searchProbe = await probeMeilisearch(searchTarget, probeTimeoutMs);
          if (!searchProbe.ok) {
            throw new SetupError("probe_failed", 502, "Search connection check failed", {
              service: "search",
              status: searchProbe.status,
            });
          }
        }

        const sqlitePath = join(dataDir, "penria.db");
        const inspectTargetDb = () =>
          dbTarget.driver === "postgres"
            ? inspectPostgresDatabase(
                {
                  url: dbTarget.url,
                  migrationUrl: dbTarget.migrationUrl,
                  sslMode: dbTarget.sslMode,
                },
                {
                  timeoutMs: probeTimeoutMs,
                  migrationsFolder: defaultPostgresMigrationsFolder(env),
                },
              )
            : Promise.resolve(inspectSqliteDatabase(sqlitePath, defaultMigrationsFolder(env)));

        const preProbe = await inspectTargetDb();

        if (!preProbe.ok) {
          if (
            preProbe.status === "existing_penria_non_admin_users" ||
            preProbe.status === "foreign_or_incompatible"
          ) {
            throw new SetupError(
              "database_incompatible",
              409,
              "Target database is not compatible with Penria",
              { status: preProbe.status },
            );
          }
          throw new SetupError("probe_failed", 502, "Database connection check failed", {
            service: "database",
            status: preProbe.status,
          });
        }

        const hasMountedSecret = hasValidSecretFile(dataDir);
        const existingYamlSecret = envConfig.auth.secret?.trim() || "";
        const hasSecretSource =
          lockedByEnv.authSecret ||
          Boolean(existingYamlSecret) ||
          hasMountedSecret ||
          Boolean(input.authSecret);

        let reusedExisting = preProbe.status === "existing_penria_admin";
        assertSetupRequirements(
          reusedExisting,
          preProbe.existingSite?.hasTwoFactor,
          hasSecretSource,
          input,
        );

        // Resolve baseUrl precedence: site.baseUrl > top-level baseUrl (reuse confirmation) > detected fallback.
        const fallbackBaseUrl = context?.fallbackBaseUrl?.trim() || undefined;
        const persistedBaseUrl = lockedByEnv.baseUrl
          ? undefined
          : (input.site?.baseUrl ?? input.baseUrl ?? fallbackBaseUrl);
        const effectiveBaseUrl = lockedByEnv.baseUrl
          ? envConfig.server.baseUrl
          : (persistedBaseUrl ?? envConfig.server.baseUrl);

        // Snapshot existing YAML & .secret for clean rollback if DB migration/claim fails before commit.
        const configPath = join(dataDir, "penria.config.yaml");
        const secretPath = join(dataDir, ".secret");
        const prevYaml = readOptionalFile(configPath);
        const prevSecret = readOptionalFile(secretPath);

        const configPatch: SetupConfigPatch = {
          ...(persistedBaseUrl ? { baseUrl: persistedBaseUrl } : {}),
          ...(dbTarget.driver === "sqlite"
            ? { database: { driver: "sqlite" } }
            : {
                database: {
                  driver: "postgres",
                  url: dbTarget.url,
                  sslMode: dbTarget.sslMode,
                },
              }),
          cache: cacheTarget,
          search: searchTarget,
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
        let dbCommitted = false;
        let claimAttempted = false;
        let siteTitle = input.site?.title ?? envConfig.site.title;
        let postCount = 0;
        let adminCount = 0;

        try {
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

          const claimInitialAdmin = async (
            db: Parameters<typeof createPenriaAuth>[0]["db"],
            dialect: "sqlite" | "postgres",
            repos: ReturnType<typeof createSqliteRepositories>,
          ) => {
            const tempAuth = createPenriaAuth({
              db,
              dialect,
              secret: effectiveSecret,
              baseUrl: effectiveBaseUrl,
            });
            const authCtx = await tempAuth.$context;
            const hash = await authCtx.password.hash(input.admin!.password);
            claimAttempted = true;
            await repos.admins.claim({ name: input.admin!.name, email: input.admin!.email }, hash, {
              ...envConfig.site,
              title: input.site!.title,
              ...(input.site!.description !== undefined
                ? { description: input.site!.description }
                : {}),
              defaultLocale: input.site!.defaultLocale,
            });
            dbCommitted = true;
          };

          if (dbTarget.driver === "postgres") {
            const pg = await openPostgres(dbTarget);
            const lockClient = await pg.pool.connect();
            let lockClientError: Error | null = null;
            const onLockClientError = (err: Error) => {
              lockClientError = err;
            };
            lockClient.on("error", onLockClientError);
            try {
              await lockClient.query("SELECT pg_advisory_lock($1)", [PG_SETUP_LOCK_KEY]);

              // Re-inspect under advisory lock to close TOCTOU across concurrent containers.
              const lockedProbe = await inspectTargetDb();
              if (!lockedProbe.ok) {
                throw new SetupError(
                  "database_incompatible",
                  409,
                  "Target database is not compatible with Penria",
                  { status: lockedProbe.status },
                );
              }
              reusedExisting = lockedProbe.status === "existing_penria_admin";
              assertSetupRequirements(
                reusedExisting,
                lockedProbe.existingSite?.hasTwoFactor,
                hasSecretSource,
                input,
              );

              await pg.migrate(defaultPostgresMigrationsFolder(env));
              const repos = createPostgresRepositories(pg.db);
              if (!reusedExisting) {
                await claimInitialAdmin(pg.db, "postgres", repos);
              }
              if (lockClientError) throw lockClientError;

              const finalProbe = await inspectTargetDb();
              siteTitle = finalProbe.existingSite?.title ?? siteTitle;
              postCount = finalProbe.existingSite?.postCount ?? 0;
              adminCount = finalProbe.existingSite?.adminCount ?? 1;
            } finally {
              let unlockError: unknown = null;
              if (!lockClientError) {
                try {
                  await lockClient.query("SELECT pg_advisory_unlock($1)", [PG_SETUP_LOCK_KEY]);
                } catch (err) {
                  unlockError = err;
                }
              }
              lockClient.release(Boolean(lockClientError || unlockError));
              lockClient.off("error", onLockClientError);
              await pg.close();
            }
          } else {
            mkdirSync(dataDir, { recursive: true });
            const sqliteClient = openSqlite(sqlitePath);
            try {
              sqliteClient.migrate(defaultMigrationsFolder(env));
              const repos = createSqliteRepositories(sqliteClient.db);
              if (!reusedExisting) {
                await claimInitialAdmin(sqliteClient.db, "sqlite", repos);
              }
            } finally {
              await sqliteClient.close();
            }

            const finalProbe = await inspectTargetDb();
            siteTitle = finalProbe.existingSite?.title ?? siteTitle;
            postCount = finalProbe.existingSite?.postCount ?? 0;
            adminCount = finalProbe.existingSite?.adminCount ?? 1;
          }

          const booted = await bootstrapPenria({ ...options, dataDir, env });
          runtime = booted;
          mode = "active";
          rmSync(tokenPath, { force: true });
        } catch (error) {
          // If DB claim failed with an ambiguous error (e.g. lost connection after COMMIT),
          // re-inspect target DB before rolling back YAML/.secret so a committed setup keeps its config.
          let rollback = !dbCommitted && !claimAttempted;
          if (!dbCommitted && claimAttempted) {
            try {
              const postErrorProbe = await inspectTargetDb();
              rollback =
                postErrorProbe.status === "empty" ||
                postErrorProbe.status === "existing_penria_no_users";
            } catch {
              // An inconclusive probe cannot rule out a committed claim.
            }
          }
          if (rollback) {
            if (yamlWritten) restoreOptionalFile(configPath, prevYaml);
            if (secretWritten) restoreOptionalFile(secretPath, prevSecret);
          }
          throw error;
        }

        const response: SetupCompleteResponse = {
          ok: true,
          reusedExisting,
          siteTitle,
          postCount,
          adminCount,
          nextAdminPath: reusedExisting ? "/admin/login" : "/admin",
        };
        return { response, runtime };
      } finally {
        commitInFlight = false;
      }
    },
    async health(): Promise<PenriaHealthSnapshot> {
      if (!runtime) {
        return {
          ok: true,
          db: false,
          migrationsReady: false,
          search: "disabled",
          setupRequired: true,
          mode: "setup",
        };
      }
      return runtime.health();
    },
    async shutdown() {
      if (runtime) {
        await runtime.shutdown();
      }
    },
  };
}
