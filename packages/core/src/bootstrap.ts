import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import type { BetterAuthPlugin } from "better-auth";
import { z } from "zod";
import { createPenriaAuth } from "./auth";
import { loadConfig, resolveDataDir } from "./config";
import {
  defaultPostgresMigrationsFolder,
  openPostgres,
  type PenriaPostgresClient,
} from "./db/postgres/client";
import { createPostgresRepositories } from "./db/postgres/repositories";
import { buildCategoryTree } from "./db/repositories/helpers";
import { defaultMigrationsFolder, openSqlite } from "./db/sqlite/client";
import { createSqliteRepositories } from "./db/sqlite/repositories";
import { MemoryCacheProvider } from "./providers/cache/memory";
import {
  createRedisReadCache,
  NOOP_PUBLIC_READ_CACHE,
  type PublicCacheNamespace,
  type PublicReadCache,
} from "./providers/cache/read-cache";
import { createRedisCacheProvider } from "./providers/cache/redis";
import type { CacheProvider } from "./providers/cache/types";
import { MeilisearchProvider } from "./providers/search/meilisearch";
import { MiniSearchProvider } from "./providers/search/minisearch";
import type { SearchProvider } from "./providers/search/types";
import { LocalStorageProvider } from "./providers/storage/local";
import { CommentService, type TurnstileVerifier } from "./services/comments";
import { EngagementService } from "./services/engagement";
import { FontService } from "./services/fonts";
import { MediaService } from "./services/media";
import { MomentService } from "./services/moments";
import { PageService } from "./services/pages";
import { PostAccessService } from "./services/post-access";
import { PostService } from "./services/posts";
import { SettingsService } from "./services/settings";

export function ensureSecretFile(path: string, onCreate?: (value: string) => void) {
  const value = randomBytes(32).toString("base64url");
  try {
    writeFileSync(path, value, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    return readFileSync(path, "utf8").trim();
  }
  onCreate?.(value);
  return value;
}

const credentials = z.object({
  name: z.string().trim().min(1),
  email: z.email().toLowerCase(),
  password: z.string().min(8).max(128),
});
type Credentials = z.infer<typeof credentials>;

export type PenriaSqliteClient = ReturnType<typeof openSqlite>;
export type PenriaDatabaseClient = PenriaSqliteClient | PenriaPostgresClient;

export interface BootstrapOptions {
  dataDir?: string;
  env?: NodeJS.ProcessEnv;
  extraPlugins?: BetterAuthPlugin[];
  verifyTurnstile?: TurnstileVerifier;
  commentMinSubmitMs?: number;
}

export async function bootstrapPenria({
  dataDir,
  env = process.env,
  extraPlugins,
  verifyTurnstile,
  commentMinSubmitMs,
}: BootstrapOptions = {}) {
  dataDir ??= resolveDataDir(env);
  const uploads = join(dataDir, "uploads");
  const fontsDir = join(dataDir, "fonts");
  mkdirSync(uploads, { recursive: true });
  mkdirSync(fontsDir, { recursive: true });
  mkdirSync(join(dataDir, "backups"), { recursive: true });
  const config = loadConfig(dataDir, env);

  if (config.storage.driver !== "local") {
    throw new Error("S3 storage driver is not implemented yet; configure storage.driver = local");
  }
  if (config.database.driver === "postgres" && !config.database.url) {
    throw new Error("PostgreSQL driver requires database.url");
  }
  if (config.cache.driver === "redis" && !config.cache.url) {
    throw new Error("Redis cache driver requires cache.url");
  }
  if (config.search.driver === "meilisearch" && !config.search.url) {
    throw new Error("Meilisearch search driver requires search.url");
  }

  const secret = config.auth.secret ?? ensureSecretFile(join(dataDir, ".secret"));
  const tokenPath = join(dataDir, ".setup-token");

  const database: PenriaDatabaseClient =
    config.database.driver === "postgres"
      ? await openPostgres({
          url: config.database.url!,
          migrationUrl: config.database.migrationUrl,
          sslMode: config.database.sslMode,
        })
      : openSqlite(join(dataDir, "penria.db"));

  let cache: CacheProvider | undefined;
  let commentRateLimitCache: CacheProvider | undefined;
  let unlockRateLimitCache: CacheProvider | undefined;
  let search: SearchProvider | undefined;

  try {
    if (database.dialect === "postgres") {
      await database.migrate(defaultPostgresMigrationsFolder(env));
    } else {
      database.migrate(defaultMigrationsFolder(env));
    }

    const repositories =
      database.dialect === "postgres"
        ? createPostgresRepositories(database.db)
        : createSqliteRepositories(database.db);

    await repositories.settings.seedIfEmpty(config.site);

    if (env.PENRIA_RESET_2FA === "true") {
      const cleared = await repositories.admins.resetAllTwoFactor();
      console.warn(
        `[Penria] PENRIA_RESET_2FA=true active: cleared two-factor authentication (${cleared} record(s)). Remove PENRIA_RESET_2FA after signing back in.`,
      );
    }

    const auth = createPenriaAuth({
      db: database.db,
      dialect: database.dialect,
      secret,
      baseUrl: config.server.baseUrl,
      appName: config.site.title,
      extraPlugins,
    });
    const authContext = await auth.$context;

    let retireSetupToken = false;

    async function claim(input: Credentials, removeTokenNow = true) {
      const { name, email, password } = credentials.parse(input);
      const hash = await authContext.password.hash(password);
      const id = await repositories.admins.claim({ name, email }, hash);
      if (removeTokenNow) rmSync(tokenPath, { force: true });
      return id;
    }

    if (!(await repositories.admins.setupRequired())) {
      retireSetupToken = true;
    } else if (env.PENRIA_ADMIN_EMAIL && env.PENRIA_ADMIN_PASSWORD) {
      await claim(
        {
          name: "Admin",
          email: env.PENRIA_ADMIN_EMAIL,
          password: env.PENRIA_ADMIN_PASSWORD,
        },
        false,
      );
      retireSetupToken = true;
    } else {
      ensureSecretFile(tokenPath, () =>
        console.log(`Penria setup required. Read the one-time token from ${tokenPath}`),
      );
    }

    let claimInFlight = false;
    let pendingClaim: Promise<string> | undefined;
    let closing = false;
    async function claimAdmin({ token, ...input }: Credentials & { token: string }) {
      if (closing || claimInFlight) {
        throw new Error("Setup is closed");
      }
      claimInFlight = true;
      const run = (async () => {
        if (!(await repositories.admins.setupRequired())) {
          throw new Error("Setup is closed");
        }
        const expected = Buffer.from(readFileSync(tokenPath, "utf8").trim());
        const provided = Buffer.from(token);
        if (expected.length !== provided.length || !timingSafeEqual(provided, expected)) {
          throw new Error("Invalid setup token");
        }
        return claim(input);
      })();
      pendingClaim = run;
      try {
        return await run;
      } finally {
        claimInFlight = false;
        pendingClaim = undefined;
      }
    }

    const baseOrigin = new URL(config.server.baseUrl).origin;
    let readCache: PublicReadCache = NOOP_PUBLIC_READ_CACHE;
    if (config.cache.driver === "redis") {
      cache = await createRedisCacheProvider(config.cache.url!);
      commentRateLimitCache = cache;
      unlockRateLimitCache = cache;
      readCache = createRedisReadCache(cache);
    } else {
      cache = new MemoryCacheProvider();
      commentRateLimitCache = new MemoryCacheProvider(4096);
      unlockRateLimitCache = new MemoryCacheProvider(2048);
    }

    const storage = new LocalStorageProvider(uploads);
    search =
      config.search.driver === "meilisearch"
        ? new MeilisearchProvider({
            url: config.search.url!,
            apiKey: config.search.apiKey,
            indexName: config.search.indexName,
          })
        : new MiniSearchProvider();

    const settings = new SettingsService(repositories.settings, config.site, readCache);
    const fonts = new FontService(fontsDir, settings);
    const media = new MediaService(repositories, storage, config.storage, baseOrigin);
    const warmSnapshotAt = new Date();
    const postAccess = new PostAccessService(repositories.posts, secret, baseOrigin);
    const posts = new PostService(
      repositories,
      storage,
      search,
      baseOrigin,
      warmSnapshotAt,
      readCache,
      postAccess,
    );
    const moments = new MomentService(repositories.moments, readCache, baseOrigin);
    const pages = new PageService(repositories.pages, posts, readCache, baseOrigin);
    await posts.rerenderOutdatedDocuments();
    const comments = new CommentService(repositories, settings, commentRateLimitCache, secret, {
      turnstileSecretKey: config.auth.turnstile?.secretKey,
      verifyTurnstile,
      minSubmitMs: commentMinSubmitMs,
      readCache,
    });
    const engagement = new EngagementService(
      repositories.posts,
      cache,
      secret,
      undefined,
      readCache,
    );

    // Retire .setup-token only after every runtime provider (DB, cache, search) has started.
    if (retireSetupToken) {
      rmSync(tokenPath, { force: true });
    }

    const activeSearch = search;
    const activeCache = cache;
    const activeCommentCache = commentRateLimitCache;
    const activeUnlockCache = unlockRateLimitCache;

    const warming = setImmediate().then(() => posts.syncSearch({ reindex: true }));
    let retrying: Promise<void> | undefined;
    const retry = setInterval(() => {
      retrying ??= posts.syncSearch({ reindex: activeSearch.status() === "failed" }).finally(() => {
        retrying = undefined;
      });
    }, 30000);
    retry.unref();

    return {
      dataDir,
      config,
      database,
      repositories,
      auth,
      cache: activeCache,
      unlockRateLimitCache: activeUnlockCache,
      readCache,
      storage,
      search: activeSearch,
      settings,
      fonts,
      media,
      posts,
      postAccess,
      moments,
      pages,
      comments,
      engagement,
      claimAdmin,
      getSiteSettings: () => settings.get(),
      getPublicTaxonomy: async () => {
        await posts.reconcileScheduledIfDue();
        return readCache.getOrLoad(
          "taxonomy",
          "public",
          async () => {
            const [categories, tags] = await Promise.all([
              repositories.taxonomy.listCategoriesWithCounts({ publishedOnly: true }),
              repositories.taxonomy.listTagsWithCounts({ publishedOnly: true }),
            ]);
            return {
              categories,
              categoryTree: buildCategoryTree(categories),
              tags: tags.filter((tag) => tag.postCount > 0),
            };
          },
          { resolveTtlMs: () => posts.getPublicCacheTtlMs() },
        );
      },
      invalidatePublicCache: (...namespaces: PublicCacheNamespace[]) =>
        readCache.invalidate(...namespaces),
      async health() {
        const dbOk = await database.ping();
        const setupRequired = dbOk ? await repositories.admins.setupRequired() : false;
        return {
          ok: dbOk,
          db: dbOk,
          migrationsReady: true,
          search: activeSearch.status(),
          setupRequired,
          mode: "active" as const,
        };
      },
      async shutdown() {
        closing = true;
        clearInterval(retry);
        await Promise.allSettled([warming, retrying, pendingClaim]);
        const dbOk = await database.ping();
        try {
          await engagement.stop(dbOk);
        } catch (error) {
          console.error("Failed to flush views during shutdown", error);
        }
        const closers: Promise<unknown>[] = [activeSearch.close?.() ?? Promise.resolve()];
        if (activeCache.close) closers.push(activeCache.close());
        if (activeCommentCache !== activeCache && activeCommentCache.close) {
          closers.push(activeCommentCache.close());
        }
        if (activeUnlockCache !== activeCache && activeUnlockCache.close) {
          closers.push(activeUnlockCache.close());
        }
        closers.push(database.close());
        await Promise.allSettled(closers);
      },
    };
  } catch (error) {
    await Promise.allSettled([
      search?.close?.() ?? Promise.resolve(),
      cache?.close?.() ?? Promise.resolve(),
      commentRateLimitCache && commentRateLimitCache !== cache
        ? (commentRateLimitCache.close?.() ?? Promise.resolve())
        : Promise.resolve(),
      unlockRateLimitCache && unlockRateLimitCache !== cache
        ? (unlockRateLimitCache.close?.() ?? Promise.resolve())
        : Promise.resolve(),
      database.close(),
    ]);
    throw error;
  }
}

export type PenriaRuntime = Awaited<ReturnType<typeof bootstrapPenria>>;
