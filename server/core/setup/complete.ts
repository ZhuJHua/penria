import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  type PenriaConfig,
  type SetupCompleteInput,
  type SetupCompleteResponse,
  setupCompleteSchema,
} from "../../../shared/schema";
import { createPenriaAuth } from "../auth";
import { type BootstrapOptions, bootstrapPenria, type PenriaRuntime } from "../bootstrap";
import { loadConfig } from "../config";
import { defaultPostgresMigrationsFolder, openPostgres } from "../db/postgres/client";
import { createPostgresRepositories } from "../db/postgres/repositories";
import { defaultMigrationsFolder, openSqlite } from "../db/sqlite/client";
import { createSqliteRepositories } from "../db/sqlite/repositories";
import { SetupError } from "../errors";
import { probeMeilisearch } from "../providers/search/meilisearch";
import { detectEnvLocks } from "./config-writer";
import {
  checkConnection,
  createConfigPersistenceTransaction,
  hasValidSecretFile,
  inspectDatabaseTarget,
  resolveInfrastructureTargets,
} from "./infrastructure";
import type { DnsLookupFn } from "./ssrf";

const PG_SETUP_LOCK_KEY = 7015200;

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

async function claimInitialAdmin(params: {
  db: Parameters<typeof createPenriaAuth>[0]["db"];
  dialect: "sqlite" | "postgres";
  repos: ReturnType<typeof createSqliteRepositories>;
  effectiveSecret: string;
  effectiveBaseUrl: string;
  envConfig: PenriaConfig;
  input: SetupCompleteInput;
  onAttempt: () => void;
  onCommitted: () => void;
}): Promise<void> {
  const { db, dialect, repos, effectiveSecret, effectiveBaseUrl, envConfig, input } = params;
  const tempAuth = createPenriaAuth({
    db,
    dialect,
    secret: effectiveSecret,
    baseUrl: effectiveBaseUrl,
  });
  const authCtx = await tempAuth.$context;
  const hash = await authCtx.password.hash(input.admin!.password);
  params.onAttempt();
  await repos.admins.claim({ name: input.admin!.name, email: input.admin!.email }, hash, {
    ...envConfig.site,
    title: input.site!.title,
    ...(input.site!.description !== undefined ? { description: input.site!.description } : {}),
    defaultLocale: input.site!.defaultLocale,
  });
  params.onCommitted();
}

export interface CompleteSetupParams {
  rawInput: SetupCompleteInput;
  fallbackBaseUrl?: string;
  dataDir: string;
  tokenPath: string;
  env: NodeJS.ProcessEnv;
  probeTimeoutMs: number;
  dnsLookup?: DnsLookupFn;
  bootstrapOptions: BootstrapOptions;
  verifySetupToken: (token: string) => void;
  onActivated: (runtime: PenriaRuntime) => void;
}

export async function executeCompleteSetup(params: CompleteSetupParams): Promise<{
  response: SetupCompleteResponse;
  runtime: PenriaRuntime;
}> {
  const {
    rawInput,
    fallbackBaseUrl: rawFallbackBaseUrl,
    dataDir,
    tokenPath,
    env,
    probeTimeoutMs,
    dnsLookup,
    bootstrapOptions,
    verifySetupToken,
    onActivated,
  } = params;

  const input = setupCompleteSchema.parse(rawInput);
  verifySetupToken(input.token);

  const { lockedByEnv } = detectEnvLocks(env);
  const envConfig = loadConfig(dataDir, env);
  const targets = resolveInfrastructureTargets(input, envConfig, lockedByEnv);

  if (targets.search.driver === "meilisearch") {
    checkConnection("search", await probeMeilisearch(targets.search, probeTimeoutMs, dnsLookup));
  }

  const inspectTargetDb = () =>
    inspectDatabaseTarget(targets.database, dataDir, env, probeTimeoutMs, dnsLookup);
  const preProbe = await inspectTargetDb();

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
  checkConnection("database", preProbe);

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
  const fallbackBaseUrl = rawFallbackBaseUrl?.trim() || undefined;
  const persistedBaseUrl = lockedByEnv.baseUrl
    ? undefined
    : (input.site?.baseUrl ?? input.baseUrl ?? fallbackBaseUrl);
  const effectiveBaseUrl = lockedByEnv.baseUrl
    ? envConfig.server.baseUrl
    : (persistedBaseUrl ?? envConfig.server.baseUrl);

  const persistence = createConfigPersistenceTransaction({
    dataDir,
    env,
    envConfig,
    lockedByEnv,
    targets,
    input,
    persistedBaseUrl,
  });

  let dbCommitted = false;
  let claimAttempted = false;
  let siteTitle = input.site?.title ?? envConfig.site.title;
  let postCount = 0;
  let adminCount = 0;
  let bootedRuntime: PenriaRuntime;

  try {
    const effectiveSecret = persistence.persist();
    const claimCallbacks = {
      effectiveSecret,
      effectiveBaseUrl,
      envConfig,
      input,
      onAttempt: () => {
        claimAttempted = true;
      },
      onCommitted: () => {
        dbCommitted = true;
      },
    };

    if (targets.database.driver === "postgres") {
      const pg = await openPostgres(targets.database);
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
          await claimInitialAdmin({ db: pg.db, dialect: "postgres", repos, ...claimCallbacks });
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
      const sqliteClient = openSqlite(join(dataDir, "penria.db"));
      try {
        sqliteClient.migrate(defaultMigrationsFolder(env));
        const repos = createSqliteRepositories(sqliteClient.db);
        if (!reusedExisting) {
          await claimInitialAdmin({
            db: sqliteClient.db,
            dialect: "sqlite",
            repos,
            ...claimCallbacks,
          });
        }
      } finally {
        await sqliteClient.close();
      }

      const finalProbe = await inspectTargetDb();
      siteTitle = finalProbe.existingSite?.title ?? siteTitle;
      postCount = finalProbe.existingSite?.postCount ?? 0;
      adminCount = finalProbe.existingSite?.adminCount ?? 1;
    }

    bootedRuntime = await bootstrapPenria({ ...bootstrapOptions, dataDir, env });
    onActivated(bootedRuntime);
    rmSync(tokenPath, { force: true });
  } catch (error) {
    // If DB claim failed with an ambiguous error (e.g. lost connection after COMMIT),
    // re-inspect target DB before rolling back YAML/.secret so a committed setup keeps its config.
    let rollback = !dbCommitted && !claimAttempted;
    if (!dbCommitted && claimAttempted) {
      try {
        const postErrorProbe = await inspectTargetDb();
        rollback =
          postErrorProbe.status === "empty" || postErrorProbe.status === "existing_penria_no_users";
      } catch {
        // An inconclusive probe cannot rule out a committed claim.
      }
    }
    if (rollback) {
      persistence.rollback();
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
  return { response, runtime: bootedRuntime };
}
