import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupStateResponseSchema, type TiptapDoc } from "../../../shared/schema";
import {
  assertSafeSetupHost,
  assertSafeSetupTarget,
  bootstrapPenria,
  buildPgClientConfig,
  buildPgPoolConfig,
  createAuthSecondaryStorage,
  createPenriaAuth,
  createPenriaHost,
  createRedisCacheProvider,
  createSqliteRepositories,
  defaultMigrationsFolder,
  detectEnvLocks,
  inspectSqliteDatabase,
  isBlockedSetupIp,
  LocalStorageProvider,
  loadConfig,
  MeilisearchProvider,
  MemoryCacheProvider,
  openSqlite,
  type PenriaHost,
  PostService,
  parsePostgresUrl,
  probeMeilisearch,
  resolvePgSslConfig,
  resolveRedisKeyPrefix,
  SearchUnavailableError,
  SetupError,
  writeSetupConfigYaml,
} from "../index";
import * as meiliHttp from "../providers/search/http";

const contentJson: TiptapDoc = {
  type: "doc",
  attrs: { v: 3 },
  content: [{ type: "paragraph", content: [{ type: "text", text: "Hello Penria" }] }],
};

describe("Setup SSRF policy", () => {
  it("allows localhost, RFC1918, Docker bridge, and Tailscale while blocking cloud metadata IPs and hosts", async () => {
    for (const allowed of [
      "127.0.0.1",
      "::1",
      "10.0.0.5",
      "172.18.0.3",
      "192.168.1.50",
      "100.64.0.5",
      "100.100.100.201",
      "1.1.1.1",
    ]) {
      expect(isBlockedSetupIp(allowed)).toBe(false);
    }

    for (const blocked of [
      "169.254.169.254",
      "169.254.0.1",
      "100.100.100.200",
      "fe80::1",
      "fe80::abcd%eth0",
      "fd00:ec2::254",
      "::ffff:169.254.169.254",
      "::ffff:a9fe:a9fe",
      "0:0:0:0:0:ffff:6464:64c8",
      "::ffff:100.100.100.200",
      "64:ff9b::169.254.169.254",
      "::ffff:0:a9fe:a9fe",
      "64:ff9b:1::a9fe:a9fe",
      "64:ff9b:1:a9fe:a9:fe00::",
    ]) {
      expect(isBlockedSetupIp(blocked)).toBe(true);
    }

    // Hostname & numeric-IP canonicalization checks
    await expect(
      assertSafeSetupTarget("http://100.64.0.5:7700", ["http:", "https:"]),
    ).resolves.toBeInstanceOf(URL);
    await expect(
      assertSafeSetupTarget("postgresql://user:pass@172.18.0.2:5432/penria", [
        "postgres:",
        "postgresql:",
      ]),
    ).resolves.toBeInstanceOf(URL);

    // Non-canonical numeric/hex IPv4 forms for 169.254.169.254
    await expect(
      assertSafeSetupTarget("http://2852039166/", ["http:", "https:"]),
    ).rejects.toMatchObject({ code: "blocked_host", status: 403 });
    await expect(assertSafeSetupHost("0xa9fea9fe")).rejects.toMatchObject({
      code: "blocked_host",
      status: 403,
    });

    // Metadata hostnames
    for (const host of ["metadata.google.internal", "metadata.google.internal.", "metadata.goog"]) {
      await expect(assertSafeSetupHost(host)).rejects.toMatchObject({
        code: "blocked_host",
        status: 403,
      });
    }

    // DNS resolution to blocked IP is caught
    const fakeLookup = async () => [{ address: "169.254.169.254", family: 4 }];
    await expect(
      assertSafeSetupHost("evil.internal", { lookup: fakeLookup }),
    ).rejects.toMatchObject({ code: "blocked_host", status: 403 });

    // DNS resolution to Docker bridge IP is allowed
    const dockerLookup = async () => [{ address: "172.18.0.4", family: 4 }];
    await expect(assertSafeSetupHost("postgres", { lookup: dockerLookup })).resolves.toBe(
      "postgres",
    );

    // Disallowed protocol
    await expect(
      assertSafeSetupTarget("file:///etc/passwd", ["http:", "https:"]),
    ).rejects.toMatchObject({ code: "invalid_config", status: 422 });
  });
});

describe("Setup-Only Host lifecycle & 5-state SQLite inspection", () => {
  let dataDir: string;
  const hosts: PenriaHost[] = [];

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), "penria-setup-"));
  });

  afterEach(async () => {
    try {
      for (const h of hosts.splice(0)) await h.shutdown();
    } finally {
      vi.restoreAllMocks();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  async function bootHost(env: NodeJS.ProcessEnv = {}) {
    const host = await createPenriaHost({ dataDir, env });
    hosts.push(host);
    return host;
  }

  it("boots in Setup-Only Mode without creating penria.db, completes SQLite setup cleanly, and permanently closes setup", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const host = await bootHost({});

    expect(host.getMode()).toBe("setup");
    expect(host.isSetupRequired()).toBe(true);
    expect(setupStateResponseSchema.parse(host.getSetupState()).setupRequired).toBe(true);
    expect(existsSync(join(dataDir, "penria.db"))).toBe(false);
    expect(existsSync(join(dataDir, ".setup-token"))).toBe(true);
    expect(statSync(join(dataDir, ".setup-token")).mode & 0o777).toBe(0o600);
    expect(await host.health()).toEqual({
      ok: true,
      db: false,
      migrationsReady: false,
      search: "disabled",
      setupRequired: true,
      mode: "setup",
    });

    const token = readFileSync(join(dataDir, ".setup-token"), "utf8").trim();
    expect(() => host.verifySetupToken("wrong-token")).toThrow(SetupError);
    expect(() => host.verifySetupToken(token)).not.toThrow();

    const { response, runtime } = await host.completeSetup({
      token,
      infrastructure: {
        database: { driver: "sqlite" },
        cache: { driver: "memory" },
        search: { driver: "minisearch" },
      },
      site: {
        title: "Morning Chronicle",
        description: "Quiet writing",
        defaultLocale: "en",
        baseUrl: "http://localhost:3000",
      },
      admin: {
        name: "Chief Editor",
        email: "editor@example.com",
        password: "strong-passphrase-123",
      },
    });

    expect(response).toEqual({
      ok: true,
      reusedExisting: false,
      siteTitle: "Morning Chronicle",
      postCount: 0,
      adminCount: 1,
      nextAdminPath: "/admin",
    });
    expect(host.getMode()).toBe("active");
    expect(existsSync(join(dataDir, ".setup-token"))).toBe(false);
    expect(existsSync(join(dataDir, "penria.config.yaml"))).toBe(true);
    expect(statSync(join(dataDir, "penria.config.yaml")).mode & 0o777).toBe(0o600);
    expect(await host.health()).toMatchObject({
      ok: true,
      db: true,
      migrationsReady: true,
      setupRequired: false,
      mode: "active",
    });

    // Setup is permanently closed after activation
    expect(() => host.verifySetupToken(token)).toThrow(
      expect.objectContaining({ code: "setup_closed", status: 403 }),
    );
    await expect(
      host.completeSetup({
        token,
        infrastructure: {
          database: { driver: "sqlite" },
          cache: { driver: "memory" },
          search: { driver: "minisearch" },
        },
      }),
    ).rejects.toMatchObject({ code: "setup_closed", status: 403 });

    // Admin can immediately sign in and site settings match
    expect((await runtime.settings.get()).title).toBe("Morning Chronicle");
    const signedIn = await runtime.auth.api.signInEmail({
      body: { email: "editor@example.com", password: "strong-passphrase-123" },
    });
    expect(signedIn.user.role).toBe("admin");

    await host.shutdown();

    // Restarting boots directly in Active Mode without regenerating .setup-token
    const restarted = await bootHost({});
    expect(restarted.getMode()).toBe("active");
    expect(existsSync(join(dataDir, ".setup-token"))).toBe(false);
  });

  it("recovers from an interrupted setup (migrated DB with zero users)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const dbPath = join(dataDir, "penria.db");
    const sqlite = openSqlite(dbPath);
    sqlite.migrate(defaultMigrationsFolder());
    await sqlite.close();

    expect(inspectSqliteDatabase(dbPath)).toMatchObject({
      ok: true,
      status: "existing_penria_no_users",
      existingSite: { adminCount: 0, postCount: 0, pendingMigrations: 0 },
    });

    const host = await bootHost({});
    expect(host.getMode()).toBe("setup");
    const token = readFileSync(host.tokenPath, "utf8").trim();

    const { response } = await host.completeSetup({
      token,
      infrastructure: {
        database: { driver: "sqlite" },
        cache: { driver: "memory" },
        search: { driver: "minisearch" },
      },
      site: {
        title: "Recovered Journal",
        defaultLocale: "zh-CN",
        baseUrl: "http://localhost:3000",
      },
      admin: {
        name: "Owner",
        email: "owner@example.com",
        password: "strong-passphrase-456",
      },
    });
    expect(response).toMatchObject({
      ok: true,
      reusedExisting: false,
      siteTitle: "Recovered Journal",
      adminCount: 1,
      nextAdminPath: "/admin",
    });
  });

  it("reuses an existing Penria DB with admin (writing custom authSecret when provided) and auto-activates on restart", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    // Prepare a real migrated Penria DB with 1 admin + 1 published post, then remove YAML
    const seed = await bootstrapPenria({
      dataDir,
      env: {
        PENRIA_ADMIN_EMAIL: "existing@example.com",
        PENRIA_ADMIN_PASSWORD: "existing-password-123",
        PENRIA_SITE_TITLE: "Existing Paper",
      },
    });
    const admin = (await seed.repositories.admins.findPrimaryAdmin())!;
    await seed.posts.create(admin.id, {
      title: "Legacy Article",
      excerpt: "",
      contentJson,
      status: "published",
      allowComments: true,
      pinned: false,
    });
    await seed.shutdown();

    // Read-only inspector detects existing_penria_admin with exact counts
    const dbPath = join(dataDir, "penria.db");
    expect(inspectSqliteDatabase(dbPath)).toMatchObject({
      ok: true,
      status: "existing_penria_admin",
      existingSite: {
        title: "Existing Paper",
        postCount: 1,
        adminCount: 1,
        pendingMigrations: 0,
      },
    });

    // Startup against existing local SQLite with admin auto-activates cleanly
    const autoHost = await bootHost({});
    expect(autoHost.getMode()).toBe("active");
    await autoHost.shutdown();

    // Test reuse path via completeSetup (start host in setup mode, then attach existing DB)
    const reuseDir = mkdtempSync(join(tmpdir(), "penria-reuse-"));
    try {
      const reuseHost = await createPenriaHost({ dataDir: reuseDir, env: {} });
      hosts.push(reuseHost);
      const token = readFileSync(reuseHost.tokenPath, "utf8").trim();

      // Copy migrated existing DB into reuseDir before completing setup
      const seed2 = openSqlite(dbPath);
      await seed2.backup(join(reuseDir, "penria.db"));
      await seed2.close();

      const customSecret = "reused-auth-secret-at-least-32-characters-long";
      const { response, runtime } = await reuseHost.completeSetup(
        {
          token,
          infrastructure: {
            database: { driver: "sqlite" },
            cache: { driver: "memory" },
            search: { driver: "minisearch" },
          },
          authSecret: customSecret,
        },
        { fallbackBaseUrl: "https://reused.example.com" },
      );

      expect(response).toEqual({
        ok: true,
        reusedExisting: true,
        siteTitle: "Existing Paper",
        postCount: 1,
        adminCount: 1,
        nextAdminPath: "/admin/login",
      });
      expect(runtime.config.server.baseUrl).toBe("https://reused.example.com");
      expect(readFileSync(join(reuseDir, "penria.config.yaml"), "utf8")).toContain(
        "https://reused.example.com",
      );
      expect(readFileSync(join(reuseDir, ".secret"), "utf8").trim()).toBe(customSecret);
      expect(statSync(join(reuseDir, ".secret")).mode & 0o777).toBe(0o600);
    } finally {
      rmSync(reuseDir, { recursive: true, force: true });
    }
  });

  it("fails startup without issuing a token when SQLite or migrations cannot be read", async () => {
    const path = join(dataDir, "penria.db");
    writeFileSync(path, "not a SQLite file");
    expect(inspectSqliteDatabase(path)).toMatchObject({ ok: false, status: "unreachable" });
    await expect(bootHost()).rejects.toMatchObject({ code: "probe_failed", status: 503 });
    rmSync(path);
    const locked = new DatabaseSync(path);
    try {
      locked.exec("BEGIN EXCLUSIVE");
      await expect(bootHost()).rejects.toMatchObject({
        code: "probe_failed",
        status: 503,
        details: { status: "unreachable" },
      });
    } finally {
      locked.close();
    }
    const db = openSqlite(path);
    db.migrate();
    await db.close();
    await expect(
      bootHost({ PENRIA_MIGRATIONS_DIR: join(dataDir, "missing") }),
    ).rejects.toMatchObject({ code: "probe_failed", status: 503 });
    expect(existsSync(join(dataDir, ".setup-token"))).toBe(false);
  });

  it("refuses non-admin user databases and foreign/incompatible databases", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const dbPath = join(dataDir, "penria.db");

    const host = await bootHost({});
    expect(host.getMode()).toBe("setup");
    const token = readFileSync(host.tokenPath, "utf8").trim();

    // 1. Migrated Penria DB containing only a non-admin user
    const sqlite = openSqlite(dbPath);
    sqlite.migrate(defaultMigrationsFolder());
    sqlite.sqlite
      .prepare(
        "INSERT INTO users (id, name, email, email_verified, role, created_at, updated_at) VALUES ('u1', 'Bob', 'bob@example.com', 1, 'user', 1, 1)",
      )
      .run();
    await sqlite.close();

    expect(inspectSqliteDatabase(dbPath)).toMatchObject({
      ok: false,
      status: "existing_penria_non_admin_users",
    });

    await expect(bootHost()).rejects.toMatchObject({ code: "probe_failed", status: 503 });
    await expect(
      host.completeSetup({
        token,
        infrastructure: {
          database: { driver: "sqlite" },
          cache: { driver: "memory" },
          search: { driver: "minisearch" },
        },
        site: { title: "X", defaultLocale: "en", baseUrl: "http://localhost:3000" },
        admin: { name: "Admin", email: "a@example.com", password: "password-12345" },
      }),
    ).rejects.toMatchObject({
      code: "database_incompatible",
      status: 409,
      details: { status: "existing_penria_non_admin_users" },
    });

    // 2. Foreign DB with non-Penria tables
    rmSync(dbPath, { force: true });
    const foreign = new DatabaseSync(dbPath);
    foreign.exec("CREATE TABLE wordpress_posts (id INTEGER PRIMARY KEY, title TEXT);");
    foreign.close();

    expect(inspectSqliteDatabase(dbPath)).toMatchObject({
      ok: false,
      status: "foreign_or_incompatible",
    });
    await expect(bootHost()).rejects.toMatchObject({ code: "probe_failed", status: 503 });
    await expect(
      host.completeSetup({
        token,
        infrastructure: {
          database: { driver: "sqlite" },
          cache: { driver: "memory" },
          search: { driver: "minisearch" },
        },
        site: { title: "X", defaultLocale: "en", baseUrl: "http://localhost:3000" },
        admin: { name: "Admin", email: "a@example.com", password: "password-12345" },
      }),
    ).rejects.toMatchObject({
      code: "database_incompatible",
      status: 409,
      details: { status: "foreign_or_incompatible" },
    });
  });

  it("enforces ENV locks and never persists ENV-locked secrets or fields to penria.config.yaml", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const envSecret = "env-secret-must-never-touch-disk-32-chars!";
    const env = {
      PENRIA_CACHE_DRIVER: "memory",
      PENRIA_SEARCH_DRIVER: "minisearch",
      PENRIA_BASE_URL: "https://locked.example.com",
      PENRIA_AUTH_SECRET: envSecret,
    };
    const host = await bootHost(env);
    const state = host.getSetupState("http://localhost:3000");
    expect(state.lockedByEnv).toEqual({
      database: false,
      cache: true,
      search: true,
      baseUrl: true,
      authSecret: true,
    });
    expect(state.envDrivers).toEqual({ cache: "memory", search: "minisearch" });
    expect(state.detectedBaseUrl).toBe("https://locked.example.com");

    const token = readFileSync(host.tokenPath, "utf8").trim();

    // Attempting to override ENV-locked cache or authSecret returns 409 env_locked
    await expect(
      host.completeSetup({
        token,
        infrastructure: {
          database: { driver: "sqlite" },
          cache: { driver: "memory" },
          search: { driver: "env" },
        },
        site: { title: "Locked Site", defaultLocale: "en", baseUrl: "https://locked.example.com" },
        admin: { name: "Admin", email: "a@example.com", password: "password-12345" },
      }),
    ).rejects.toMatchObject({ code: "env_locked", status: 409 });

    await expect(
      host.completeSetup({
        token,
        infrastructure: {
          database: { driver: "sqlite" },
          cache: { driver: "env" },
          search: { driver: "env" },
        },
        site: { title: "Locked Site", defaultLocale: "en", baseUrl: "https://locked.example.com" },
        admin: { name: "Admin", email: "a@example.com", password: "password-12345" },
        authSecret: "attempt-to-override-env-secret-32-chars!!",
      }),
    ).rejects.toMatchObject({ code: "env_locked", status: 409 });

    // Respecting driver: "env" succeeds without writing ENV-locked values/secrets to disk
    const { response } = await host.completeSetup(
      {
        token,
        infrastructure: {
          database: { driver: "sqlite" },
          cache: { driver: "env" },
          search: { driver: "env" },
        },
        site: { title: "Locked Site", defaultLocale: "en", baseUrl: "https://locked.example.com" },
        admin: { name: "Admin", email: "a@example.com", password: "password-12345" },
      },
      { fallbackBaseUrl: "https://fallback-ignored.example.com" },
    );
    expect(response.ok).toBe(true);

    const yamlText = readFileSync(join(dataDir, "penria.config.yaml"), "utf8");
    expect(yamlText).not.toContain(envSecret);
    expect(yamlText).not.toContain("locked.example.com");
    expect(yamlText).not.toContain("fallback-ignored.example.com");
    expect(yamlText).not.toContain("cache:");
    expect(yamlText).not.toContain("search:");
    expect(existsSync(join(dataDir, ".secret"))).toBe(false);
  });

  it("keeps preconfigured YAML on an unclaimed DB in Setup-Only Mode, and refuses to reopen /setup when configured DB is unreachable", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    // 1. Preconfigured YAML pointing to an unclaimed local SQLite DB stays in Setup-Only Mode
    writeFileSync(
      join(dataDir, "penria.config.yaml"),
      "database:\n  driver: sqlite\nsite:\n  title: Preconfigured\n",
    );
    const host = await bootHost({});
    expect(host.getMode()).toBe("setup");
    expect(existsSync(join(dataDir, "penria.db"))).toBe(false);
    const token = readFileSync(host.tokenPath, "utf8").trim();

    const { response } = await host.completeSetup({
      token,
      infrastructure: {
        database: { driver: "sqlite" },
        cache: { driver: "memory" },
        search: { driver: "minisearch" },
      },
      site: { title: "Claimed Preconfig", defaultLocale: "en", baseUrl: "http://localhost:3000" },
      admin: { name: "Admin", email: "pre@example.com", password: "password-12345" },
    });
    expect(response.ok).toBe(true);
    expect(host.getMode()).toBe("active");
    await host.shutdown();

    // 2. Preconfigured YAML pointing to an unreachable PostgreSQL DB NEVER reopens /setup
    const outageDir = mkdtempSync(join(tmpdir(), "penria-outage-"));
    const closedServer = createServer();
    await new Promise<void>((resolve) => closedServer.listen(0, "127.0.0.1", resolve));
    const closedPort = (closedServer.address() as { port: number }).port;
    await new Promise<void>((resolve) => closedServer.close(() => resolve()));
    try {
      writeFileSync(
        join(outageDir, "penria.config.yaml"),
        `database:\n  driver: postgres\n  url: postgresql://penria:pass@127.0.0.1:${closedPort}/penria\n  sslMode: disable\n`,
      );
      await expect(
        createPenriaHost({ dataDir: outageDir, env: {}, probeTimeoutMs: 400 }),
      ).rejects.toThrow();
      expect(existsSync(join(outageDir, ".setup-token"))).toBe(false);

      // 3. ENV-only PostgreSQL outage (no YAML) must ALSO throw and never enter Setup-Only Mode
      const envOutageDir = mkdtempSync(join(tmpdir(), "penria-env-outage-"));
      try {
        await expect(
          createPenriaHost({
            dataDir: envOutageDir,
            env: {
              PENRIA_DATABASE_URL: `postgresql://penria:pass@127.0.0.1:${closedPort}/penria`,
              PENRIA_DATABASE_SSL_MODE: "disable",
            },
            probeTimeoutMs: 400,
          }),
        ).rejects.toMatchObject({ code: "probe_failed", status: 503 });
        expect(existsSync(join(envOutageDir, ".setup-token"))).toBe(false);
      } finally {
        rmSync(envOutageDir, { recursive: true, force: true });
      }
    } finally {
      rmSync(outageDir, { recursive: true, force: true });
    }
  });

  it("supports top-level baseUrl override on reuse mode and infers URL-only ENV drivers consistently", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    // URL-only ENV vars infer drivers identically in loadConfig() and detectEnvLocks()
    // AND take precedence over conflicting YAML drivers.
    const overrideDir = mkdtempSync(join(tmpdir(), "penria-env-override-"));
    try {
      writeFileSync(
        join(overrideDir, "penria.config.yaml"),
        "database:\n  driver: sqlite\ncache:\n  driver: memory\nsearch:\n  driver: minisearch\n",
      );
      const urlOnlyEnv = {
        PENRIA_DATABASE_URL: "postgresql://penria:secret@127.0.0.1:5432/penria",
        PENRIA_CACHE_URL: "redis://127.0.0.1:6379/0",
        PENRIA_SEARCH_URL: "http://127.0.0.1:7700",
      };
      const cfg = loadConfig(overrideDir, urlOnlyEnv);
      const locks = detectEnvLocks(urlOnlyEnv);
      expect(cfg.database.driver).toBe("postgres");
      expect(cfg.cache.driver).toBe("redis");
      expect(cfg.search.driver).toBe("meilisearch");
      expect(locks.lockedByEnv).toMatchObject({ database: true, cache: true, search: true });
      expect(locks.envDrivers).toEqual({
        database: "postgres",
        cache: "redis",
        search: "meilisearch",
      });

      // writeSetupConfigYaml preserves existing database.migrationUrl ONLY when database.url matches
      writeFileSync(
        join(overrideDir, "penria.config.yaml"),
        "database:\n  driver: postgres\n  url: postgresql://app:pw@db:5432/penria\n  migrationUrl: postgresql://migrator:pw@db:5432/penria\n",
      );
      const sameTarget = writeSetupConfigYaml(
        overrideDir,
        {
          database: {
            driver: "postgres",
            url: "postgresql://app:pw@db:5432/penria",
            sslMode: "require",
          },
        },
        {},
      );
      expect(sameTarget.database).toMatchObject({
        driver: "postgres",
        url: "postgresql://app:pw@db:5432/penria",
        migrationUrl: "postgresql://migrator:pw@db:5432/penria",
        sslMode: "require",
      });

      // Switching to a different PostgreSQL database.url drops stale migrationUrl
      const switchedTarget = writeSetupConfigYaml(
        overrideDir,
        {
          database: {
            driver: "postgres",
            url: "postgresql://app:pw@new-db:5432/penria_prod",
            sslMode: "verify-full",
          },
        },
        {},
      );
      expect(switchedTarget.database).toMatchObject({
        driver: "postgres",
        url: "postgresql://app:pw@new-db:5432/penria_prod",
        sslMode: "verify-full",
      });
      expect(switchedTarget.database.migrationUrl).toBeUndefined();
    } finally {
      rmSync(overrideDir, { recursive: true, force: true });
    }

    // Top-level baseUrl takes precedence over fallbackBaseUrl on reuse mode
    const seed = await bootstrapPenria({
      dataDir,
      env: {
        PENRIA_ADMIN_EMAIL: "topurl@example.com",
        PENRIA_ADMIN_PASSWORD: "existing-password-123",
      },
    });
    await seed.shutdown();
    const reuseDir = mkdtempSync(join(tmpdir(), "penria-reuse-baseurl-"));
    try {
      const host = await createPenriaHost({ dataDir: reuseDir, env: {} });
      hosts.push(host);
      const token = readFileSync(host.tokenPath, "utf8").trim();
      const s = openSqlite(join(dataDir, "penria.db"));
      await s.backup(join(reuseDir, "penria.db"));
      await s.close();

      const { runtime } = await host.completeSetup(
        {
          token,
          infrastructure: {
            database: { driver: "sqlite" },
            cache: { driver: "memory" },
            search: { driver: "minisearch" },
          },
          baseUrl: "https://confirmed.example.com",
        },
        { fallbackBaseUrl: "http://127.0.0.1:3000" },
      );
      expect(runtime.config.server.baseUrl).toBe("https://confirmed.example.com");
      expect(readFileSync(join(reuseDir, "penria.config.yaml"), "utf8")).toContain(
        "https://confirmed.example.com",
      );
    } finally {
      rmSync(reuseDir, { recursive: true, force: true });
    }
  });

  it("probes built-in SQLite states, reports existingAuthSecretPresent, and blocks 2FA reuse without an existing or provided secret", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});

    // 1. Fresh host: built-in SQLite probe is empty and existingAuthSecretPresent is false
    const host = await bootHost({});
    const token = readFileSync(host.tokenPath, "utf8").trim();
    expect(host.getSetupState().existingAuthSecretPresent).toBe(false);
    expect(
      await host.testConnection({
        service: "database",
        token,
        config: { driver: "sqlite" },
      }),
    ).toMatchObject({
      ok: true,
      service: "database",
      driver: "sqlite",
      status: "empty",
    });

    // Whitespace-only .secret does not count as valid; non-empty .secret does
    const secretFile = join(dataDir, ".secret");
    writeFileSync(secretFile, "   \n", { mode: 0o600 });
    expect(host.getSetupState().existingAuthSecretPresent).toBe(false);
    const persistedSecret = "mounted-secret-from-disk-at-least-32-characters";
    writeFileSync(secretFile, persistedSecret, { mode: 0o600 });
    expect(host.getSetupState().existingAuthSecretPresent).toBe(true);
    rmSync(secretFile, { force: true });
    expect(host.getSetupState().existingAuthSecretPresent).toBe(false);

    // 2. Migrated SQLite with zero users -> existing_penria_no_users
    const dbPath = join(dataDir, "penria.db");
    const emptyMigrated = openSqlite(dbPath);
    emptyMigrated.migrate(defaultMigrationsFolder());
    await emptyMigrated.close();
    expect(
      await host.testConnection({
        service: "database",
        token,
        config: { driver: "sqlite" },
      }),
    ).toMatchObject({
      ok: true,
      service: "database",
      driver: "sqlite",
      status: "existing_penria_no_users",
      existingSite: { adminCount: 0, postCount: 0, hasTwoFactor: false },
    });

    // 3. Seed an existing Penria SQLite DB (first without 2FA, then with 2FA enabled)
    const seedDir = mkdtempSync(join(tmpdir(), "penria-2fa-seed-"));
    const seedSecret = "original-2fa-auth-secret-at-least-32-characters!";
    const reuseMountedDir = mkdtempSync(join(tmpdir(), "penria-2fa-mounted-"));
    const reuseExplicitDir = mkdtempSync(join(tmpdir(), "penria-2fa-explicit-"));
    const reuseEnvDir = mkdtempSync(join(tmpdir(), "penria-2fa-env-"));
    try {
      const seed = await bootstrapPenria({
        dataDir: seedDir,
        env: {
          PENRIA_ADMIN_EMAIL: "tfadmin@example.com",
          PENRIA_ADMIN_PASSWORD: "existing-password-123",
          PENRIA_SITE_TITLE: "TwoFactor Journal",
          PENRIA_AUTH_SECRET: seedSecret,
        },
      });
      await seed.shutdown();

      // Copy non-2FA DB into host dataDir and probe via SQLite config
      const non2faSrc = openSqlite(join(seedDir, "penria.db"));
      await non2faSrc.backup(dbPath);
      await non2faSrc.close();
      expect(
        await host.testConnection({
          service: "database",
          token,
          config: { driver: "sqlite" },
        }),
      ).toMatchObject({
        ok: true,
        service: "database",
        driver: "sqlite",
        status: "existing_penria_admin",
        existingSite: {
          title: "TwoFactor Journal",
          adminCount: 1,
          postCount: 0,
          hasTwoFactor: false,
        },
      });

      // Mark admin with two_factor_enabled = 1 in seed DB
      const enable2faDb = openSqlite(join(seedDir, "penria.db"));
      enable2faDb.sqlite.prepare("UPDATE users SET two_factor_enabled = 1").run();
      await enable2faDb.backup(dbPath);
      await enable2faDb.close();

      // Probe detects existing_penria_admin with hasTwoFactor: true
      expect(
        await host.testConnection({
          service: "database",
          token,
          config: { driver: "sqlite" },
        }),
      ).toMatchObject({
        ok: true,
        service: "database",
        driver: "sqlite",
        status: "existing_penria_admin",
        existingSite: {
          title: "TwoFactor Journal",
          adminCount: 1,
          postCount: 0,
          hasTwoFactor: true,
        },
      });

      const restarted = await bootHost();
      expect(restarted.getMode()).toBe("setup");
      expect(restarted.getSetupState().existingTwoFactor).toBe(true);
      expect(existsSync(join(dataDir, ".secret"))).toBe(false);

      // Reusing 2FA DB with NO ENV secret, NO .secret file, and NO authSecret input rejects with 400 two_factor_secret_required
      await expect(
        host.completeSetup({
          token,
          infrastructure: {
            database: { driver: "sqlite" },
            cache: { driver: "memory" },
            search: { driver: "minisearch" },
          },
        }),
      ).rejects.toMatchObject({ code: "two_factor_secret_required", status: 400 });
      expect(existsSync(join(dataDir, ".secret"))).toBe(false);
      expect(existsSync(join(dataDir, "penria.config.yaml"))).toBe(false);

      // Succeeds when a mounted .secret file already exists on disk (and preserves its exact value)
      const mountedHost = await createPenriaHost({ dataDir: reuseMountedDir, env: {} });
      hosts.push(mountedHost);
      const mountedToken = readFileSync(mountedHost.tokenPath, "utf8").trim();
      writeFileSync(join(reuseMountedDir, ".secret"), seedSecret, { mode: 0o600 });
      expect(mountedHost.getSetupState().existingAuthSecretPresent).toBe(true);
      const copy1 = openSqlite(join(seedDir, "penria.db"));
      await copy1.backup(join(reuseMountedDir, "penria.db"));
      await copy1.close();
      const mountedDone = await mountedHost.completeSetup({
        token: mountedToken,
        infrastructure: {
          database: { driver: "sqlite" },
          cache: { driver: "memory" },
          search: { driver: "minisearch" },
        },
      });
      expect(mountedDone.response.reusedExisting).toBe(true);
      expect(readFileSync(join(reuseMountedDir, ".secret"), "utf8").trim()).toBe(seedSecret);

      // Succeeds when explicit authSecret is provided in input
      const explicitHost = await createPenriaHost({ dataDir: reuseExplicitDir, env: {} });
      hosts.push(explicitHost);
      const explicitToken = readFileSync(explicitHost.tokenPath, "utf8").trim();
      const copy2 = openSqlite(join(seedDir, "penria.db"));
      await copy2.backup(join(reuseExplicitDir, "penria.db"));
      await copy2.close();
      const explicitDone = await explicitHost.completeSetup({
        token: explicitToken,
        infrastructure: {
          database: { driver: "sqlite" },
          cache: { driver: "memory" },
          search: { driver: "minisearch" },
        },
        authSecret: seedSecret,
      });
      expect(explicitDone.response.reusedExisting).toBe(true);
      expect(readFileSync(join(reuseExplicitDir, ".secret"), "utf8").trim()).toBe(seedSecret);

      // Succeeds via ENV PENRIA_AUTH_SECRET + ENV-locked sqlite probe (useEnv: true)
      const envHost = await createPenriaHost({
        dataDir: reuseEnvDir,
        env: { PENRIA_DATABASE_DRIVER: "sqlite", PENRIA_AUTH_SECRET: seedSecret },
      });
      hosts.push(envHost);
      expect(envHost.getSetupState().existingAuthSecretPresent).toBe(true);
      const envToken = readFileSync(envHost.tokenPath, "utf8").trim();
      const copy3 = openSqlite(join(seedDir, "penria.db"));
      await copy3.backup(join(reuseEnvDir, "penria.db"));
      await copy3.close();
      expect(
        await envHost.testConnection({ service: "database", token: envToken, useEnv: true }),
      ).toMatchObject({
        ok: true,
        service: "database",
        driver: "sqlite",
        status: "existing_penria_admin",
        existingSite: { hasTwoFactor: true },
      });
      const envDone = await envHost.completeSetup({
        token: envToken,
        infrastructure: {
          database: { driver: "env" },
          cache: { driver: "memory" },
          search: { driver: "minisearch" },
        },
      });
      expect(envDone.response.reusedExisting).toBe(true);
      expect(existsSync(join(reuseEnvDir, ".secret"))).toBe(false);

      // Existing YAML auth.secret counts in existingAuthSecretPresent, and submitting explicit authSecret
      // strips stale YAML auth.secret so the newly written 0600 .secret file is authoritative on boot.
      const reuseYamlOverrideDir = mkdtempSync(join(tmpdir(), "penria-2fa-yaml-override-"));
      const reuseYamlKeepDir = mkdtempSync(join(tmpdir(), "penria-2fa-yaml-keep-"));
      try {
        const staleYamlSecret = "stale-yaml-secret-that-must-be-cleared-32-chars!";
        writeFileSync(
          join(reuseYamlOverrideDir, "penria.config.yaml"),
          `database:\n  driver: sqlite\nauth:\n  secret: "${staleYamlSecret}"\n`,
          { mode: 0o600 },
        );
        const yamlOverrideHost = await createPenriaHost({
          dataDir: reuseYamlOverrideDir,
          env: {},
        });
        hosts.push(yamlOverrideHost);
        expect(yamlOverrideHost.getSetupState().existingAuthSecretPresent).toBe(true);
        const yamlOverrideToken = readFileSync(yamlOverrideHost.tokenPath, "utf8").trim();
        const copy4 = openSqlite(join(seedDir, "penria.db"));
        await copy4.backup(join(reuseYamlOverrideDir, "penria.db"));
        await copy4.close();

        const overrideDone = await yamlOverrideHost.completeSetup({
          token: yamlOverrideToken,
          infrastructure: {
            database: { driver: "sqlite" },
            cache: { driver: "memory" },
            search: { driver: "minisearch" },
          },
          authSecret: seedSecret,
        });
        expect(overrideDone.response.reusedExisting).toBe(true);
        expect(readFileSync(join(reuseYamlOverrideDir, ".secret"), "utf8").trim()).toBe(seedSecret);
        const writtenYaml = readFileSync(join(reuseYamlOverrideDir, "penria.config.yaml"), "utf8");
        expect(writtenYaml).not.toContain(staleYamlSecret);
        expect(overrideDone.runtime.config.auth.secret).toBeUndefined();

        // Keeping YAML auth.secret (no explicit authSecret submitted) reuses 2FA DB without writing .secret
        writeFileSync(
          join(reuseYamlKeepDir, "penria.config.yaml"),
          `database:\n  driver: sqlite\nauth:\n  secret: "${seedSecret}"\n`,
          { mode: 0o600 },
        );
        const yamlKeepHost = await createPenriaHost({ dataDir: reuseYamlKeepDir, env: {} });
        hosts.push(yamlKeepHost);
        expect(yamlKeepHost.getSetupState().existingAuthSecretPresent).toBe(true);
        const yamlKeepToken = readFileSync(yamlKeepHost.tokenPath, "utf8").trim();
        const copy5 = openSqlite(join(seedDir, "penria.db"));
        await copy5.backup(join(reuseYamlKeepDir, "penria.db"));
        await copy5.close();
        const keepDone = await yamlKeepHost.completeSetup({
          token: yamlKeepToken,
          infrastructure: {
            database: { driver: "sqlite" },
            cache: { driver: "memory" },
            search: { driver: "minisearch" },
          },
        });
        expect(keepDone.response.reusedExisting).toBe(true);
        expect(existsSync(join(reuseYamlKeepDir, ".secret"))).toBe(false);
        expect(keepDone.runtime.config.auth.secret).toBe(seedSecret);
      } finally {
        rmSync(reuseYamlOverrideDir, { recursive: true, force: true });
        rmSync(reuseYamlKeepDir, { recursive: true, force: true });
      }
    } finally {
      rmSync(seedDir, { recursive: true, force: true });
      rmSync(reuseMountedDir, { recursive: true, force: true });
      rmSync(reuseExplicitDir, { recursive: true, force: true });
      rmSync(reuseEnvDir, { recursive: true, force: true });
    }
  });
});

describe("PostgreSQL URL security, SSL modes, and bounded Redis connect", () => {
  it("rejects dangerous pg-connection-string query parameters and maps SSL modes cleanly", () => {
    for (const badUrl of [
      "postgresql://u:p@db.internal:5432/penria?host=169.254.169.254",
      "postgresql://u:p@db.internal:5432/penria?hostaddr=169.254.169.254",
      "postgresql://u:p@db.internal:5432/penria?sslcert=/etc/passwd",
      "postgresql://u:p@db.internal:5432/penria?sslkey=/app/.secret",
      "postgresql://u:p@db.internal:5432/penria?sslrootcert=/etc/ssl/cert.pem",
      "postgresql://u:p@db.internal:5432/penria?passfile=/root/.pgpass",
    ]) {
      expect(() => parsePostgresUrl(badUrl)).toThrow(
        expect.objectContaining({ code: "invalid_config", status: 422 }),
      );
    }

    const parsed = buildPgClientConfig(
      "postgresql://myuser:p%40ss@db.internal:5433/penria_db?application_name=penria",
      "verify-full",
    );
    expect(parsed).toMatchObject({
      host: "db.internal",
      port: 5433,
      database: "penria_db",
      user: "myuser",
      password: "p@ss",
      application_name: "penria",
      ssl: { rejectUnauthorized: true },
    });
    expect("connectionString" in parsed).toBe(false);

    expect(resolvePgSslConfig("disable")).toBe(false);
    expect(resolvePgSslConfig("require")).toEqual({ rejectUnauthorized: false });
    expect(resolvePgSslConfig("verify-full")).toEqual({ rejectUnauthorized: true });
    const verifyCa = resolvePgSslConfig("verify-ca") as {
      rejectUnauthorized?: boolean;
      checkServerIdentity?: () => undefined;
    };
    expect(verifyCa.rejectUnauthorized).toBe(true);
    expect(verifyCa.checkServerIdentity?.()).toBeUndefined();

    expect(
      buildPgPoolConfig("postgresql://penria:pass@db.internal:5432/penria", undefined, {
        searchPath: "penria_test_abc123",
      }).options,
    ).toBe("-c search_path=penria_test_abc123");
    expect(() =>
      buildPgPoolConfig("postgresql://penria:pass@db.internal:5432/penria", undefined, {
        searchPath: "public; DROP SCHEMA public CASCADE",
      }),
    ).toThrow(SetupError);
  });

  it("rejects cleanly within bounded timeout when initial Redis connect fails", async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const closedPort = (server.address() as { port: number }).port;
    await new Promise<void>((resolve) => server.close(() => resolve()));

    const start = performance.now();
    await expect(
      createRedisCacheProvider(`redis://127.0.0.1:${closedPort}/0`, { connectTimeoutMs: 400 }),
    ).rejects.toThrow();
    expect(performance.now() - start).toBeLessThan(2_000);

    // Failed Redis startup during bootstrapPenria must NOT delete .setup-token early
    const tokenDir = mkdtempSync(join(tmpdir(), "penria-token-keep-"));
    try {
      const seed = await bootstrapPenria({
        dataDir: tokenDir,
        env: {
          PENRIA_ADMIN_EMAIL: "tokenkeep@example.com",
          PENRIA_ADMIN_PASSWORD: "existing-password-123",
        },
      });
      await seed.shutdown();
      writeFileSync(join(tokenDir, ".setup-token"), "keep-me-on-redis-failure", { mode: 0o600 });
      await expect(
        bootstrapPenria({
          dataDir: tokenDir,
          env: { PENRIA_CACHE_URL: `redis://127.0.0.1:${closedPort}/0` },
        }),
      ).rejects.toThrow();
      expect(existsSync(join(tokenDir, ".setup-token"))).toBe(true);
    } finally {
      rmSync(tokenDir, { recursive: true, force: true });
    }
  });

  it("fails fast on runtime Redis outage (disableOfflineQueue) and never blocks close()", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const sockets = new Set<import("node:net").Socket>();
    const fakeRedis = createServer((socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      let buffer = "";
      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        // Minimal RESP2 responder for client handshake & PING/GET commands
        while (buffer.startsWith("*")) {
          const lines = buffer.split("\r\n");
          const argc = Number(lines[0]?.slice(1));
          if (!Number.isInteger(argc) || lines.length < argc * 2 + 2) break;
          const cmd = (lines[2] ?? "").toUpperCase();
          buffer = lines.slice(argc * 2 + 1).join("\r\n");
          if (cmd === "PING") socket.write("+PONG\r\n");
          else if (cmd === "GET") socket.write("$-1\r\n");
          else socket.write("+OK\r\n");
        }
      });
    });

    await new Promise<void>((resolve) => fakeRedis.listen(0, "127.0.0.1", resolve));
    const port = (fakeRedis.address() as { port: number }).port;
    const cache = await createRedisCacheProvider(`redis://127.0.0.1:${port}`, {
      connectTimeoutMs: 1_000,
    });
    expect(await cache.get("hello")).toBeUndefined();

    // Simulate sudden Redis outage: drop sockets and close server
    for (const s of sockets) s.destroy();
    await new Promise<void>((resolve) => fakeRedis.close(() => resolve()));
    await new Promise((resolve) => setTimeout(resolve, 30));

    // With disableOfflineQueue: true, commands fail fast and close() does not hang
    const opStart = performance.now();
    await expect(cache.get("hello")).rejects.toThrow();
    expect(performance.now() - opStart).toBeLessThan(1_000);

    const closeStart = performance.now();
    await cache.close?.();
    expect(performance.now() - closeStart).toBeLessThan(1_000);
  });

  it("isolates Redis keys with explicit or baseUrl-derived keyPrefix and backs Better Auth secondaryStorage", async () => {
    const dir = mkdtempSync(join(tmpdir(), "penria-redis-prefix-"));
    const recordedCommands: string[][] = [];
    const fakeRedis = createServer((socket) => {
      let buffer = "";
      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        while (buffer.startsWith("*")) {
          const lines = buffer.split("\r\n");
          const argc = Number(lines[0]?.slice(1));
          if (!Number.isInteger(argc) || lines.length < argc * 2 + 2) break;
          const args: string[] = [];
          for (let i = 0; i < argc; i++) args.push(lines[i * 2 + 2] ?? "");
          buffer = lines.slice(argc * 2 + 1).join("\r\n");
          const cmd = (args[0] ?? "").toUpperCase();
          recordedCommands.push([cmd, ...args.slice(1)]);
          if (cmd === "PING") socket.write("+PONG\r\n");
          else if (cmd === "GET") socket.write("$-1\r\n");
          else if (cmd === "EVAL") socket.write(":1\r\n");
          else socket.write("+OK\r\n");
        }
      });
    });

    try {
      await new Promise<void>((resolve) => fakeRedis.listen(0, "127.0.0.1", resolve));
      const port = (fakeRedis.address() as { port: number }).port;

      const prefixA = resolveRedisKeyPrefix("https://a.example.com");
      const prefixB = resolveRedisKeyPrefix("https://b.example.com");
      expect(prefixA).toMatch(/^penria:[0-9a-f]{12}:$/);
      expect(prefixA).not.toBe(prefixB);
      expect(resolveRedisKeyPrefix("https://a.example.com", "custom-site")).toBe("custom-site:");

      const cfg = loadConfig(dir, { PENRIA_REDIS_KEY_PREFIX: "tenant-x" });
      expect(cfg.cache.keyPrefix).toBe("tenant-x");

      const cache = await createRedisCacheProvider(`redis://127.0.0.1:${port}`, {
        connectTimeoutMs: 1_000,
        keyPrefix: "tenant-x",
      });
      await cache.set("k1", { ok: true }, 5_000);
      await cache.get("k1");
      await cache.del("k1");
      await cache.close?.();

      expect(recordedCommands.find((c) => c[0] === "SET")?.[1]).toBe("tenant-x:k1");
      expect(recordedCommands.find((c) => c[0] === "GET")?.[1]).toBe("tenant-x:k1");
      expect(recordedCommands.find((c) => c[0] === "DEL")?.[1]).toBe("tenant-x:k1");

      // Better Auth secondaryStorage adapter prefixes keys with auth: and converts seconds -> ms.
      const backing = new MemoryCacheProvider();
      const secondary = createAuthSecondaryStorage(backing);
      await secondary.set("session-1", "payload", 60);
      expect(await backing.get("auth:session-1")).toBe("payload");
      expect(await secondary.get("session-1")).toBe("payload");
      expect(await secondary.getAndDelete("session-1")).toBe("payload");
      expect(await secondary.get("session-1")).toBeNull();
      expect(await secondary.increment("rl:ip", 30)).toBe(1);
      expect(await secondary.increment("rl:ip", 30)).toBe(2);
      await secondary.delete("rl:ip");
      expect(await backing.get("auth:rl:ip")).toBeUndefined();

      const sqlite = openSqlite(":memory:");
      try {
        sqlite.migrate();
        const auth = createPenriaAuth({
          db: sqlite.db,
          secret: "a-sufficiently-long-test-secret-for-better-auth",
          baseUrl: "http://localhost:3000",
          secondaryStorage: secondary,
        });
        const ctx = await auth.$context;
        expect(ctx.rateLimit.storage).toBe("secondary-storage");
      } finally {
        await sqlite.close();
      }
    } finally {
      await new Promise<void>((resolve) => fakeRedis.close(() => resolve()));
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("invalidates Redis-backed Better Auth sessions on PENRIA_RESET_2FA=true and preserves YAML cache.keyPrefix on setup", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    const store = new Map<string, string>();
    let failScan = false;

    const encodeBulk = (val: string) => `$${Buffer.byteLength(val)}\r\n${val}\r\n`;
    const globToRegExp = (pattern: string) => {
      let re = "^";
      for (let i = 0; i < pattern.length; i++) {
        const ch = pattern[i]!;
        if (ch === "\\" && i + 1 < pattern.length) {
          re += pattern[++i]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        } else if (ch === "*") {
          re += ".*";
        } else if (ch === "?") {
          re += ".";
        } else {
          re += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        }
      }
      return new RegExp(`${re}$`);
    };

    const fakeRedis = createServer((socket) => {
      let buf = Buffer.alloc(0);
      socket.on("data", (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length > 0 && buf[0] === 0x2a) {
          const firstCrLf = buf.indexOf("\r\n");
          if (firstCrLf === -1) break;
          const argc = Number(buf.subarray(1, firstCrLf).toString("utf8"));
          let offset = firstCrLf + 2;
          const args: string[] = [];
          let complete = true;
          for (let i = 0; i < argc; i++) {
            const lenEnd = buf.indexOf("\r\n", offset);
            if (lenEnd === -1) {
              complete = false;
              break;
            }
            const len = Number(buf.subarray(offset + 1, lenEnd).toString("utf8"));
            offset = lenEnd + 2;
            if (buf.length < offset + len + 2) {
              complete = false;
              break;
            }
            args.push(buf.subarray(offset, offset + len).toString("utf8"));
            offset += len + 2;
          }
          if (!complete) break;
          buf = buf.subarray(offset);

          const cmd = (args[0] ?? "").toUpperCase();
          if (cmd === "PING") {
            socket.write("+PONG\r\n");
          } else if (cmd === "SET") {
            store.set(args[1]!, args[2]!);
            socket.write("+OK\r\n");
          } else if (cmd === "GET") {
            const val = store.get(args[1]!);
            socket.write(val === undefined ? "$-1\r\n" : encodeBulk(val));
          } else if (cmd === "DEL") {
            let deleted = 0;
            for (const key of args.slice(1)) {
              if (store.delete(key)) deleted++;
            }
            socket.write(`:${deleted}\r\n`);
          } else if (cmd === "SCAN") {
            if (failScan) {
              socket.write("-ERR scan unavailable\r\n");
            } else {
              const matchIdx = args.findIndex((a) => a.toUpperCase() === "MATCH");
              const re = matchIdx !== -1 ? globToRegExp(args[matchIdx + 1]!) : /.*/;
              const matched = [...store.keys()].filter((k) => re.test(k));
              socket.write(
                `*2\r\n$1\r\n0\r\n*${matched.length}\r\n${matched.map(encodeBulk).join("")}`,
              );
            }
          } else if (cmd === "EVAL") {
            socket.write(":1\r\n");
          } else {
            socket.write("+OK\r\n");
          }
        }
      });
    });

    const resetDir = mkdtempSync(join(tmpdir(), "penria-reset-2fa-redis-"));
    const setupDir = mkdtempSync(join(tmpdir(), "penria-redis-prefix-setup-"));
    try {
      await new Promise<void>((resolve) => fakeRedis.listen(0, "127.0.0.1", resolve));
      const port = (fakeRedis.address() as { port: number }).port;
      const redisUrl = `redis://127.0.0.1:${port}/0`;

      // 1. Existing Redis-backed Better Auth session is invalidated on PENRIA_RESET_2FA=true.
      const rt = await bootstrapPenria({
        dataDir: resetDir,
        env: {
          PENRIA_ADMIN_EMAIL: "redis2fa@example.com",
          PENRIA_ADMIN_PASSWORD: "strong-password-123",
          PENRIA_BASE_URL: "http://localhost:3000",
          PENRIA_CACHE_URL: redisUrl,
          PENRIA_REDIS_KEY_PREFIX: "blog-reset",
        },
      });
      const signInRes = await rt.auth.handler(
        new Request("http://localhost:3000/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({ email: "redis2fa@example.com", password: "strong-password-123" }),
        }),
      );
      expect(signInRes.status).toBe(200);
      const cookie = signInRes.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
      const headers = new Headers({ cookie, origin: "http://localhost:3000" });
      expect((await rt.auth.api.getSession({ headers }))?.user.email).toBe("redis2fa@example.com");
      await rt.cache.set("pub:keep", "preserved");
      expect([...store.keys()].some((k) => k.startsWith("blog-reset:auth:"))).toBe(true);
      await rt.shutdown();

      // Failing Redis invalidation aborts startup instead of silently leaving sessions active.
      failScan = true;
      await expect(
        bootstrapPenria({
          dataDir: resetDir,
          env: {
            PENRIA_RESET_2FA: "true",
            PENRIA_BASE_URL: "http://localhost:3000",
            PENRIA_CACHE_URL: redisUrl,
            PENRIA_REDIS_KEY_PREFIX: "blog-reset",
          },
        }),
      ).rejects.toThrow(/scan unavailable/i);
      failScan = false;

      // Successful PENRIA_RESET_2FA=true clears auth:* keys in Redis while keeping non-auth keys.
      const recovered = await bootstrapPenria({
        dataDir: resetDir,
        env: {
          PENRIA_RESET_2FA: "true",
          PENRIA_BASE_URL: "http://localhost:3000",
          PENRIA_CACHE_URL: redisUrl,
          PENRIA_REDIS_KEY_PREFIX: "blog-reset",
        },
      });
      try {
        expect(await recovered.auth.api.getSession({ headers })).toBeNull();
        expect([...store.keys()].some((k) => k.startsWith("blog-reset:auth:"))).toBe(false);
        expect(await recovered.cache.get("pub:keep")).toBe("preserved");
      } finally {
        await recovered.shutdown();
      }

      // 2. Explicit YAML cache.keyPrefix survives setup completion, while env-only prefix is not written to YAML.
      writeFileSync(
        join(setupDir, "penria.config.yaml"),
        `cache:\n  driver: redis\n  url: ${redisUrl}\n  keyPrefix: yaml-kept-prefix\n`,
        { mode: 0o600 },
      );
      const host = await createPenriaHost({ dataDir: setupDir, env: {} });
      try {
        const token = readFileSync(host.tokenPath, "utf8").trim();
        const { runtime } = await host.completeSetup({
          token,
          infrastructure: {
            database: { driver: "sqlite" },
            cache: { driver: "redis", url: redisUrl },
            search: { driver: "minisearch" },
          },
          site: {
            title: "Prefix Site",
            defaultLocale: "en",
            baseUrl: "http://localhost:3000",
          },
          admin: {
            name: "Admin",
            email: "prefix@example.com",
            password: "strong-password-456",
          },
        });
        expect(runtime.config.cache.keyPrefix).toBe("yaml-kept-prefix");
        expect(readFileSync(join(setupDir, "penria.config.yaml"), "utf8")).toContain(
          "keyPrefix: yaml-kept-prefix",
        );
      } finally {
        await host.shutdown();
      }

      // Env-only PENRIA_REDIS_KEY_PREFIX must not leak into penria.config.yaml.
      const envPrefixDir = mkdtempSync(join(tmpdir(), "penria-env-prefix-yaml-"));
      try {
        writeSetupConfigYaml(
          envPrefixDir,
          { cache: { driver: "redis", url: redisUrl } },
          { PENRIA_REDIS_KEY_PREFIX: "env-only-prefix" },
        );
        expect(readFileSync(join(envPrefixDir, "penria.config.yaml"), "utf8")).not.toContain(
          "env-only-prefix",
        );
      } finally {
        rmSync(envPrefixDir, { recursive: true, force: true });
      }
    } finally {
      await new Promise<void>((resolve) => fakeRedis.close(() => resolve()));
      rmSync(resetDir, { recursive: true, force: true });
      rmSync(setupDir, { recursive: true, force: true });
    }
  });
});

describe("Meilisearch probe, provider, and live DB search hydration", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), "penria-meili-"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("classifies connected, reachable_missing_index, auth_failed (incl. search-only keys), and timeout in probeMeilisearch", async () => {
    const fetchMock = vi.spyOn(meiliHttp, "requestMeili");

    fetchMock
      .mockResolvedValueOnce(Response.json({ status: "available" }, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ results: [] }, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ uid: "penria_posts" }, { status: 200 }));
    expect(
      await probeMeilisearch({ url: "http://meili:7700", apiKey: "k", indexName: "penria_posts" }),
    ).toMatchObject({ ok: true, status: "connected" });

    fetchMock
      .mockResolvedValueOnce(Response.json({ status: "available" }, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ results: [] }, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ code: "index_not_found" }, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ results: [] }, { status: 200 }));
    expect(
      await probeMeilisearch({ url: "http://meili:7700", indexName: "penria_posts" }),
    ).toMatchObject({ ok: true, status: "reachable_missing_index" });

    fetchMock
      .mockResolvedValueOnce(Response.json({ status: "available" }, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ code: "invalid_api_key" }, { status: 403 }));
    expect(
      await probeMeilisearch({
        url: "http://meili:7700",
        apiKey: "search-only-key",
        indexName: "penria_posts",
      }),
    ).toMatchObject({ ok: false, status: "auth_failed" });

    fetchMock
      .mockResolvedValueOnce(Response.json({ status: "available" }, { status: 200 }))
      .mockResolvedValueOnce(new Response("internal error", { status: 500 }));
    expect(
      await probeMeilisearch({ url: "http://meili:7700", apiKey: "k", indexName: "penria_posts" }),
    ).toMatchObject({ ok: false, status: "unreachable" });

    fetchMock.mockRejectedValueOnce(new DOMException("Timed out", "TimeoutError"));
    expect(await probeMeilisearch({ url: "http://meili:7700" }, 50)).toMatchObject({
      ok: false,
      status: "timeout",
    });
  });

  it("reindexes, replays concurrent mutations, excludes embargoed scheduled posts, and never fails publish on Meilisearch outage", async () => {
    let nextTaskUid = 1;
    let searchDown = false;
    let writeDown = false;
    let mockHits: { id: string }[] = [];
    const uploadedDocIds: string[] = [];
    const removedDocIds: string[] = [];

    vi.spyOn(meiliHttp, "requestMeili").mockImplementation(async (input, init) => {
      const url = input.href;
      const method = init?.method ?? "GET";

      if (method === "POST" && url.endsWith("/indexes")) {
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "POST" && url.endsWith("/swap-indexes")) {
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "PATCH" && url.includes("/settings")) {
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "DELETE" && url.includes("/documents/")) {
        if (writeDown) return new Response("write down", { status: 503 });
        removedDocIds.push(url.split("/documents/").pop()!);
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "DELETE" && url.endsWith("/documents")) {
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "DELETE" && /\/indexes\/[^/]+$/.test(url)) {
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "POST" && url.includes("/documents")) {
        if (writeDown) return new Response("write down", { status: 503 });
        const parsed = JSON.parse(String(init?.body ?? "[]")) as { id: string }[];
        for (const item of parsed) uploadedDocIds.push(item.id);
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "GET" && url.includes("/tasks/")) {
        return Response.json({ status: "succeeded" }, { status: 200 });
      }
      if (method === "POST" && url.endsWith("/search")) {
        if (searchDown) return new Response("service down", { status: 503 });
        return Response.json({ hits: mockHits }, { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const sqlite = openSqlite(join(dataDir, "penria.db"));
    sqlite.migrate(defaultMigrationsFolder());
    const repos = createSqliteRepositories(sqlite.db);
    const adminId = await repos.admins.claim(
      { name: "Editor", email: "meili@example.com" },
      "hashed-pw",
    );
    const storage = new LocalStorageProvider(join(dataDir, "uploads"));
    const meili = new MeilisearchProvider({
      url: "http://meili:7700",
      apiKey: "master-key",
      indexName: "penria_posts",
    });
    const postService = new PostService(repos, storage, meili, "http://localhost:3000");

    const liveA = await postService.create(adminId, {
      title: "First Live Post",
      slug: "live-a",
      excerpt: "Alpha notes",
      contentJson,
      status: "published",
      allowComments: true,
      pinned: false,
    });
    const withdrawnB = await postService.create(adminId, {
      title: "Withdrawn Post",
      slug: "withdrawn-b",
      excerpt: "Alpha notes",
      contentJson,
      status: "published",
      allowComments: true,
      pinned: false,
    });
    const liveC = await postService.create(adminId, {
      title: "Second Live Post",
      slug: "live-c",
      excerpt: "Alpha notes",
      contentJson,
      status: "published",
      allowComments: true,
      pinned: false,
    });

    // Future scheduled post must NEVER be sent to Meilisearch on create/publish or listSearchDocuments
    uploadedDocIds.length = 0;
    const futurePost = await postService.create(adminId, {
      title: "Embargoed Future Post",
      slug: "embargoed",
      excerpt: "Secret embargoed text",
      contentJson,
      status: "published",
      publishedAt: new Date(Date.now() + 3_600_000).toISOString(),
      allowComments: true,
      pinned: false,
    });
    expect(uploadedDocIds).not.toContain(futurePost.id);
    const searchDocs = await repos.posts.listSearchDocuments();
    expect(searchDocs.map((d) => d.id)).not.toContain(futurePost.id);

    // Concurrent upsert arriving during reindexAll is replayed before ready
    uploadedDocIds.length = 0;
    await meili.reindexAll(async () => {
      await meili.upsert({ id: "concurrent-doc", title: "C", excerpt: "", contentText: "" });
      return repos.posts.listSearchDocuments();
    });
    expect(meili.status()).toBe("ready");
    expect(uploadedDocIds).toContain("concurrent-doc");
    expect(uploadedDocIds).not.toContain(futurePost.id);

    // Withdraw B in DB, while Meilisearch still returns [withdrawnB, liveC, liveA] (eventual consistency!)
    await repos.posts.updateWithVersion(withdrawnB.id, withdrawnB.version, { status: "draft" });
    mockHits = [{ id: withdrawnB.id }, { id: liveC.id }, { id: liveA.id }];

    const result = await postService.searchPublic("Alpha", 10);
    // DB hydration strips withdrawnB and preserves exact Meilisearch rank order [liveC, liveA]!
    expect(result.results.map((r) => r.slug)).toEqual(["live-c", "live-a"]);

    // Meilisearch upsert outage must NOT fail a committed publish()
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    writeDown = true;
    const draftD = await postService.create(adminId, {
      title: "Resilient Publish",
      slug: "resilient-pub",
      excerpt: "",
      contentJson,
      status: "draft",
      allowComments: true,
      pinned: false,
    });
    const publishedD = await postService.publish(draftD.id, {});
    expect(publishedD.effectiveStatus).toBe("published");
    expect(warnSpy).toHaveBeenCalled();
    writeDown = false;

    // Rescheduling a live post into the future removes it from Meilisearch
    removedDocIds.length = 0;
    await postService.publish(publishedD.id, {
      publishedAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    expect(removedDocIds).toContain(publishedD.id);

    // Outage surfaces SearchUnavailableError (HTTP 503) on searchPublic
    searchDown = true;
    await expect(postService.searchPublic("Alpha", 10)).rejects.toBeInstanceOf(
      SearchUnavailableError,
    );
    searchDown = false;

    // Scheduled post becoming due right after startup warm-up snapshot is reconciled on first read
    const warmSnapshotAt = new Date();
    const soonIso = new Date(warmSnapshotAt.getTime() + 100).toISOString();
    const scheduledPost = await repos.posts.createAtomic({
      authorId: adminId,
      title: "Due Right After Warmup",
      contentJson,
      input: {
        title: "Due Right After Warmup",
        slug: "due-after-warmup",
        excerpt: "Warmup gap test",
        status: "published",
        publishedAt: soonIso,
        allowComments: true,
        pinned: false,
      },
      rendered: {
        html: "<p>Warmup gap</p>",
        text: "Warmup gap",
        toc: [],
        rendererVersion: "v1",
        wordCount: 2,
        readingTimeMinutes: 1,
      },
    });
    if (scheduledPost.kind !== "created") throw new Error("Expected created");
    uploadedDocIds.length = 0;
    const freshPostService = new PostService(
      repos,
      storage,
      meili,
      "http://localhost:3000",
      warmSnapshotAt,
    );
    await freshPostService.reconcileScheduledIfDue(new Date(warmSnapshotAt.getTime() + 200));
    expect(uploadedDocIds).toContain(scheduledPost.post.id);

    await sqlite.close();
  });

  it("uses atomic temporary-index swap in MeilisearchProvider.reindexAll and preserves live index on failure", async () => {
    let nextTaskUid = 1;
    const calls: { method: string; path: string; body?: unknown }[] = [];
    let failDocumentUpload = false;

    vi.spyOn(meiliHttp, "requestMeili").mockImplementation(async (input, init) => {
      const method = init?.method ?? "GET";
      const path = `${input.pathname}${input.search}`;
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, path, body });

      if (method === "POST" && input.pathname === "/indexes") {
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "PATCH" && input.pathname.endsWith("/settings")) {
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "POST" && input.pathname.endsWith("/documents")) {
        if (failDocumentUpload) {
          return new Response("batch error", { status: 500 });
        }
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "POST" && input.pathname === "/swap-indexes") {
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "DELETE" && /^\/indexes\/[^/]+$/.test(input.pathname)) {
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "GET" && input.pathname.startsWith("/tasks/")) {
        return Response.json({ status: "succeeded" }, { status: 200 });
      }
      if (method === "POST" && input.pathname === "/indexes/penria_posts/search") {
        return Response.json({ hits: [{ id: "live-existing" }] }, { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const meili = new MeilisearchProvider({
      url: "http://meili:7700",
      apiKey: "master-key",
      indexName: "penria_posts",
    });

    // Happy path: temp index created, configured, populated, live index ensured, swapped, temp deleted.
    await meili.reindexAll([{ id: "doc-1", title: "Hello", excerpt: "", contentText: "World" }]);
    expect(meili.status()).toBe("ready");

    const swapCall = calls.find((c) => c.method === "POST" && c.path === "/swap-indexes");
    expect(swapCall).toBeDefined();
    const swappedPair = (swapCall!.body as [{ indexes: [string, string] }])[0].indexes;
    expect(swappedPair[0]).toBe("penria_posts");
    const tempUid = swappedPair[1];
    expect(tempUid).toMatch(/^penria_posts_reindex_/);

    // Live index documents were never wiped in-place.
    expect(calls.some((c) => c.method === "DELETE" && c.path.endsWith("/documents"))).toBe(false);
    // Documents and settings were written to the temp index before swap.
    expect(
      calls.some((c) => c.method === "PATCH" && c.path === `/indexes/${tempUid}/settings`),
    ).toBe(true);
    expect(
      calls.some(
        (c) => c.method === "POST" && c.path === `/indexes/${tempUid}/documents?primaryKey=id`,
      ),
    ).toBe(true);
    // Temp index was deleted after swap.
    expect(calls.some((c) => c.method === "DELETE" && c.path === `/indexes/${tempUid}`)).toBe(true);

    // Failure path: batch upload fails -> swap is never called, temp index is cleaned up, live index still searchable.
    calls.length = 0;
    failDocumentUpload = true;
    await expect(
      meili.reindexAll([{ id: "doc-2", title: "Broken", excerpt: "", contentText: "" }]),
    ).rejects.toThrow(/batch upsert failed/i);
    expect(meili.status()).toBe("failed");

    expect(calls.some((c) => c.method === "POST" && c.path === "/swap-indexes")).toBe(false);
    expect(calls.some((c) => c.method === "DELETE" && c.path.endsWith("/documents"))).toBe(false);
    const createdTemp = calls.find(
      (c) =>
        c.method === "POST" &&
        c.path === "/indexes" &&
        String((c.body as { uid?: string })?.uid).startsWith("penria_posts_reindex_"),
    );
    const failedTempUid = (createdTemp?.body as { uid?: string } | undefined)?.uid;
    expect(failedTempUid).toMatch(/^penria_posts_reindex_/);
    expect(calls.some((c) => c.method === "DELETE" && c.path === `/indexes/${failedTempUid}`)).toBe(
      true,
    );
    expect(await meili.search("existing")).toEqual(["live-existing"]);
  });

  it("falls back to in-place reindex when Meilisearch API key is scoped to the configured index (403 on temp index)", async () => {
    let nextTaskUid = 1;
    const calls: { method: string; path: string }[] = [];

    vi.spyOn(meiliHttp, "requestMeili").mockImplementation(async (input, init) => {
      const method = init?.method ?? "GET";
      const path = `${input.pathname}${input.search}`;
      calls.push({ method, path });

      if (method === "POST" && input.pathname === "/indexes") {
        const body = init?.body ? (JSON.parse(String(init.body)) as { uid?: string }) : {};
        if (body.uid !== "penria_posts") {
          return Response.json({ message: "forbidden", code: "invalid_api_key" }, { status: 403 });
        }
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (
        (method === "PATCH" && input.pathname === "/indexes/penria_posts/settings") ||
        (method === "DELETE" && input.pathname === "/indexes/penria_posts/documents") ||
        (method === "POST" && input.pathname === "/indexes/penria_posts/documents")
      ) {
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "DELETE" && /^\/indexes\/penria_posts_reindex_/.test(input.pathname)) {
        return Response.json({ message: "forbidden" }, { status: 403 });
      }
      if (method === "GET" && input.pathname.startsWith("/tasks/")) {
        return Response.json({ status: "succeeded" }, { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const meili = new MeilisearchProvider({
      url: "http://meili:7700",
      apiKey: "scoped-key",
      indexName: "penria_posts",
    });

    await meili.reindexAll([{ id: "doc-1", title: "Scoped", excerpt: "", contentText: "Body" }]);
    expect(meili.status()).toBe("ready");
    expect(
      calls.some((c) => c.method === "DELETE" && c.path === "/indexes/penria_posts/documents"),
    ).toBe(true);
    expect(
      calls.some(
        (c) => c.method === "POST" && c.path === "/indexes/penria_posts/documents?primaryKey=id",
      ),
    ).toBe(true);
  });

  it("does not fall back to in-place wipe when temp-index document upload returns 403", async () => {
    let nextTaskUid = 1;
    const calls: { method: string; path: string }[] = [];

    vi.spyOn(meiliHttp, "requestMeili").mockImplementation(async (input, init) => {
      const method = init?.method ?? "GET";
      const path = `${input.pathname}${input.search}`;
      calls.push({ method, path });

      if (method === "POST" && input.pathname === "/indexes") {
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "PATCH" && input.pathname.endsWith("/settings")) {
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "POST" && input.pathname.endsWith("/documents")) {
        return Response.json({ message: "forbidden", code: "invalid_api_key" }, { status: 403 });
      }
      if (method === "DELETE" && /^\/indexes\/[^/]+$/.test(input.pathname)) {
        return Response.json({ taskUid: nextTaskUid++ }, { status: 202 });
      }
      if (method === "GET" && input.pathname.startsWith("/tasks/")) {
        return Response.json({ status: "succeeded" }, { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const meili = new MeilisearchProvider({
      url: "http://meili:7700",
      apiKey: "no-doc-write-key",
      indexName: "penria_posts",
    });

    await expect(
      meili.reindexAll([{ id: "doc-1", title: "Hello", excerpt: "", contentText: "Body" }]),
    ).rejects.toThrow(/batch upsert failed \(403\)/i);
    expect(meili.status()).toBe("failed");
    expect(
      calls.some((c) => c.method === "DELETE" && c.path === "/indexes/penria_posts/documents"),
    ).toBe(false);
    expect(calls.some((c) => c.method === "POST" && c.path === "/swap-indexes")).toBe(false);
    expect(
      calls.some((c) => c.method === "DELETE" && /^\/indexes\/penria_posts_reindex_/.test(c.path)),
    ).toBe(true);
  });
});
