import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parse } from "yaml";
import type { TiptapDoc } from "../../shared/schema";
import {
  bootstrapPenria,
  createSqliteRepositories,
  exportSanitizedSiteYaml,
  LocalStorageProvider,
  loadConfig,
  MemoryCacheProvider,
  MiniSearchProvider,
  openSqlite,
  runWithPasswordRotationLock,
  verifyBearerApiKey,
} from "./index";

let dataDir: string;
const instances: Awaited<ReturnType<typeof bootstrapPenria>>[] = [];
const credentials = {
  name: "Editor",
  email: "owner@example.com",
  password: "a private passphrase",
};
const headless = {
  PENRIA_ADMIN_EMAIL: credentials.email,
  PENRIA_ADMIN_PASSWORD: credentials.password,
};
const contentJson: TiptapDoc = { type: "doc", attrs: { v: 3 }, content: [] };
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "penria-core-"));
});
afterEach(async () => {
  try {
    for (const app of instances.splice(0)) await app.shutdown();
  } finally {
    vi.restoreAllMocks();
    vi.useRealTimers();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
async function start(env: NodeJS.ProcessEnv = {}) {
  const app = await bootstrapPenria({ dataDir, env });
  instances.push(app);
  return app;
}
function sqliteOf(app: Awaited<ReturnType<typeof bootstrapPenria>>) {
  if (app.database.dialect !== "sqlite") throw new Error("Expected SQLite runtime");
  return app.database;
}

it("merges ENV over YAML before generating secrets, exports only site settings and seeds once", async () => {
  const yaml = join(dataDir, "penria.config.yaml");
  writeFileSync(
    yaml,
    "server:\n  port: 8081\n  trustProxy: true\nsite:\n  title: From YAML\n  defaultLocale: en\n",
  );
  await expect(start({ PENRIA_PORT: "invalid" })).rejects.toThrow();
  expect(existsSync(join(dataDir, ".secret"))).toBe(false);
  expect(() => loadConfig(dataDir, { PENRIA_TRUST_PROXY: "invalid" })).toThrow();
  const app = await start({
    ...headless,
    PENRIA_AUTH_SECRET: "an-env-secret-long-enough-for-better-auth",
    PENRIA_SITE_TITLE: "From ENV",
    PENRIA_TRUST_PROXY: "false",
  });
  expect(app.config.server).toMatchObject({ port: 8081, trustProxy: false });
  const allSettings = await app.repositories.settings.getAll();
  expect(allSettings).toMatchObject({
    title: "From ENV",
    defaultLocale: "en",
  });
  expect(
    parse(
      exportSanitizedSiteYaml({
        ...allSettings,
        authSecret: app.config.auth.secret!,
      }),
    ),
  ).toEqual({
    site: app.config.site,
  });
  expect(existsSync(join(dataDir, ".secret"))).toBe(false);
  expect(existsSync(join(dataDir, ".setup-token"))).toBe(false);
  await app.repositories.settings.setMany({ title: "Edited" });
  await app.shutdown();
  expect(await (await start()).repositories.settings.get("title")).toBe("Edited");
});

it("migrates on startup and restores live WAL data into an independent database", async () => {
  const app = await start(headless);
  const db = sqliteOf(app);
  const { sqlite } = db;
  for (const [name, value] of Object.entries({
    journal_mode: "wal",
    synchronous: 1,
    busy_timeout: 5000,
    foreign_keys: 1,
    cache_size: -20000,
    temp_store: 2,
  }))
    expect(Object.values(sqlite.prepare(`PRAGMA ${name}`).get()!)).toEqual([value]);
  const { id } = sqlite.prepare("SELECT id FROM users").get()!;
  const post = await app.repositories.posts.create({
    authorId: String(id),
    title: "备份",
    slug: "backup",
    contentJson,
    status: "published",
  });
  const dest = join(dataDir, "backups", "online.db");
  await db.backup(dest);
  await app.repositories.posts.updateWithVersion(post.id, 1, { title: "after snapshot" });
  const restored = openSqlite(dest);
  try {
    restored.migrate();
    const repos = createSqliteRepositories(restored.db);
    expect(await repos.posts.findById(post.id)).toEqual(post);
    expect(await repos.settings.getAll()).toEqual(app.config.site);
    expect(restored.sqlite.prepare("PRAGMA integrity_check").get()).toEqual({
      integrity_check: "ok",
    });
  } finally {
    restored.close();
  }
});

it("admits one admin claim across connections, signs in, and revokes scoped API keys", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const app = await start();
  const peer = await start();
  const path = join(dataDir, ".setup-token");
  const token = readFileSync(path, "utf8");
  for (const name of [".secret", ".setup-token"])
    expect(statSync(join(dataDir, name)).mode & 0o777).toBe(0o600);
  expect(log.mock.calls.filter(([line]) => String(line).includes(".setup-token"))).toHaveLength(1);
  expect(log.mock.calls.some(([line]) => String(line).includes(token))).toBe(false);
  expect(await app.health()).toMatchObject({
    setupRequired: true,
    db: true,
    migrationsReady: true,
  });
  await expect(app.claimAdmin({ ...credentials, token: "x".repeat(token.length) })).rejects.toThrow(
    "Invalid setup token",
  );
  const claims = await Promise.allSettled(
    [app, peer].map((core) => core.claimAdmin({ ...credentials, token })),
  );
  expect(claims.filter((c) => c.status === "fulfilled")).toHaveLength(1);
  expect(claims.filter((c) => c.status === "rejected")).toHaveLength(1);
  expect(existsSync(path)).toBe(false);
  await expect(app.claimAdmin({ ...credentials, token })).rejects.toThrow("Setup is closed");
  expect((await app.health()).setupRequired).toBe(false);
  expect(sqliteOf(app).sqlite.prepare("SELECT count(*) AS n FROM accounts").get()?.n).toBe(1);
  await expect(
    app.auth.api.signUpEmail({ body: { ...credentials, email: "another@example.com" } }),
  ).rejects.toThrow();
  const signed = await app.auth.api.signInEmail({ body: credentials, returnHeaders: true });
  expect(signed.response.user.role).toBe("admin");
  const headers = new Headers({
    cookie: signed.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; "),
  });
  expect((await peer.auth.api.getSession({ headers }))?.user.id).toBe(signed.response.user.id);
  const key = await app.auth.api.createApiKey({ headers, body: { name: "writer" } });
  expect(key.key).toMatch(/^penria_/);
  const bearer = `Bearer ${key.key}`;
  for (let i = 0; i < 12; i++) {
    expect(await verifyBearerApiKey(peer.auth, bearer, { posts: ["write"] })).toMatchObject({
      ok: true,
      key: { id: key.id },
    });
  }
  expect(await verifyBearerApiKey(peer.auth, bearer, { posts: ["force"] })).toEqual({
    ok: false,
    status: 401,
  });

  const limited = await app.auth.api.createApiKey({
    body: {
      name: "tight",
      userId: key.referenceId,
      rateLimitEnabled: true,
      rateLimitMax: 1,
      rateLimitTimeWindow: 60_000,
    },
  });
  expect(
    await verifyBearerApiKey(peer.auth, `Bearer ${limited.key}`, { posts: ["write"] }),
  ).toMatchObject({ ok: true, key: { id: limited.id } });
  const throttled = await verifyBearerApiKey(peer.auth, `Bearer ${limited.key}`, {
    posts: ["write"],
  });
  expect(throttled).toMatchObject({ ok: false, status: 429 });
  if (!throttled.ok && throttled.status === 429) expect(throttled.retryAfter).toBeGreaterThan(0);

  await app.auth.api.deleteApiKey({ headers, body: { keyId: key.id } });
  expect(await verifyBearerApiKey(peer.auth, bearer, { posts: ["write"] })).toEqual({
    ok: false,
    status: 401,
  });
});

it("conditionally updates the live version while preserving the saved draft and reference edges", async () => {
  const app = await start(headless);
  const peer = await start();
  const posts = app.repositories.posts;
  const authorId = (await app.auth.api.signInEmail({ body: credentials })).user.id;
  const post = await posts.create({
    title: "Hello",
    slug: "hello",
    sourceType: "moodiary",
    sourceId: "diary",
    contentJson,
    authorId,
    status: "published",
  });
  const draft = {
    title: "Unsaved",
    excerpt: "",
    coverMediaId: null,
    categoryId: null,
    tagIds: [],
    contentJson,
  };
  await posts.saveDraft(post.id, draft, 1);
  const results = await Promise.all(
    [app, peer].map((core, i) =>
      Promise.resolve().then(() =>
        core.repositories.posts.updateWithVersion(post.id, 1, { title: String(i) }),
      ),
    ),
  );
  expect(results.sort()).toEqual([false, true]);
  expect(await posts.findBySource("moodiary", "diary")).toMatchObject({
    version: 2,
    draftSnapshotJson: draft,
    draftVersion: 1,
  });
  const target = { targetSourceType: "moodiary", targetSourceId: "future" };
  await posts.replaceReferences(post.id, [target, target]);
  expect(await posts.listReferencingPosts("moodiary", "future")).toEqual(
    await posts.listPublished(),
  );
  await posts.replaceReferences(post.id, []);
  expect(await posts.listReferencingPosts("moodiary", "future")).toEqual([]);
  const taxonomy = app.repositories.taxonomy;
  const tags = await taxonomy.ensureTags(["博客", "架构", "博客"]);
  expect(await taxonomy.listTags()).toHaveLength(2);
  await taxonomy.setPostTags(
    post.id,
    tags.map((t) => t.id),
  );
  await expect(taxonomy.setPostTags(post.id, ["missing"])).rejects.toThrow();
  expect(sqliteOf(app).sqlite.prepare("SELECT COUNT(*) AS n FROM post_tags").get()?.n).toBe(2);
  expect(await taxonomy.ensureCategory("设计")).toEqual(await taxonomy.ensureCategory("设计"));
});

it("deduplicates concurrent image uploads into a single private WebP and sniffs raster bytes", async () => {
  const app = await start(headless);
  const buffer = await sharp({
    create: { width: 12, height: 9, channels: 3, background: "orange" },
  })
    .png()
    .toBuffer();
  const upload = {
    buffer,
    mimeType: "image/png",
    originalName: "../../original.png",
    uploadedBy: null,
  };
  const [row, duplicate] = await Promise.all([app.media.upload(upload), app.media.upload(upload)]);
  expect(row).toEqual(duplicate);
  expect(await app.media.upload(upload)).toEqual(row);
  expect(row).toMatchObject({
    sha256: createHash("sha256").update(buffer).digest("hex"),
    mimeType: "image/webp",
    width: 12,
    height: 9,
    status: "ready",
    visibility: "private",
  });
  const stored = await app.storage.get(row.storageKey);
  expect((await sharp(stored).metadata()).format).toBe("webp");
  expect(stored.length).toBe(row.sizeBytes);
  expect(await app.repositories.media.findReadyByHashes([row.sha256])).toEqual([row]);
  expect(
    readdirSync(join(dataDir, "uploads"), { recursive: true, withFileTypes: true }).filter((f) =>
      f.isFile(),
    ),
  ).toHaveLength(1);

  const spoofedPng = await sharp({
    create: { width: 4, height: 4, channels: 3, background: "teal" },
  })
    .png()
    .toBuffer();
  const sniffed = await app.media.upload({
    buffer: spoofedPng,
    mimeType: "application/octet-stream",
    originalName: "spoof.bin",
    uploadedBy: null,
  });
  expect(sniffed).toMatchObject({ mimeType: "image/webp", width: 4, height: 4 });
});

it("rejects byte and pixel limits before storing an object or claiming its hash", async () => {
  const app = await start({
    ...headless,
    PENRIA_MAX_UPLOAD_SIZE_MB: "1",
    PENRIA_MAX_IMAGE_PIXELS: "16",
  });
  const png = await sharp({ create: { width: 5, height: 5, channels: 3, background: "white" } })
    .png()
    .toBuffer();
  const upload = {
    buffer: png,
    mimeType: "image/png",
    originalName: "image.png",
    uploadedBy: null,
  };
  await expect(app.media.upload(upload)).rejects.toThrow(/pixel limit/i);
  await expect(
    app.media.upload({ ...upload, buffer: Buffer.alloc(1024 * 1024 + 1) }),
  ).rejects.toThrow(/size limit/i);
  await expect(
    app.media.upload({
      ...upload,
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'),
    }),
  ).rejects.toMatchObject({ code: "invalid_image", status: 400 });
  expect(readdirSync(join(dataDir, "uploads"))).toEqual([]);
  expect(sqliteOf(app).sqlite.prepare("SELECT count(*) AS n FROM media").get()?.n).toBe(0);
});

it("indexes Chinese words and mixed text and filters withdrawn posts even before index removal", async () => {
  const app = await start(headless);
  const authorId = (await app.auth.api.signInEmail({ body: credentials })).user.id;
  const post = await app.repositories.posts.create({
    authorId,
    slug: "search",
    title: "博客架构",
    contentText: "Tiptap 编辑器",
    contentJson,
    status: "published",
  });
  const peer = await start();
  await vi.waitFor(async () => expect((await peer.health()).search).toBe("ready"));
  for (const term of ["博客", "架构", "Tiptap 编辑器"])
    expect(await peer.search.search(term)).toEqual([post.id]);
  await app.repositories.posts.updateWithVersion(post.id, 1, { status: "draft" });
  expect(await peer.search.search("博客")).toEqual([post.id]);
  expect((await peer.posts.searchPublic("博客")).results).toEqual([]);
  const search = new MiniSearchProvider();
  await expect(
    search.reindexAll(async () => {
      throw new Error("Read failed");
    }),
  ).rejects.toThrow("Read failed");
  expect(search.status()).toBe("failed");
  await search.reindexAll([]);
  expect(search.status()).toBe("ready");
  await search.upsert(post);
  await search.upsert({ ...post, title: "全新文章" });
  expect(await search.search("博客")).toEqual([]);
  await search.remove(post.id);
  expect(await search.search("Tiptap")).toEqual([]);
});

it("expires fixed-window counters, supports atomic setIfAbsent, evicts LRU and confines storage keys", async () => {
  const cache = new MemoryCacheProvider(2);
  vi.useFakeTimers();
  await cache.set("a", 1);
  await cache.set("b", 2);
  await cache.get("a");
  await cache.set("c", 3);
  expect(await cache.get("b")).toBeUndefined();
  expect(await cache.setIfAbsent("nx", 1, 100)).toBe(true);
  expect(await cache.setIfAbsent("nx", 2, 100)).toBe(false);
  expect(await cache.get("nx")).toBe(1);
  vi.advanceTimersByTime(101);
  expect(await cache.setIfAbsent("nx", 2, 100)).toBe(true);
  expect(await cache.get("nx")).toBe(2);
  expect(await cache.rateLimit("ip", 1, 100)).toBe(true);
  vi.advanceTimersByTime(80);
  expect(await cache.rateLimit("ip", 1, 100)).toBe(false);
  vi.advanceTimersByTime(21);
  expect(await cache.rateLimit("ip", 1, 100)).toBe(true);
  vi.useRealTimers();
  const local = new LocalStorageProvider(dataDir);
  await local.put("a/b", Buffer.from("bytes"));
  expect(await local.exists("a/b")).toBe(true);
  await local.delete("a/b");
  expect(await local.exists("a/b")).toBe(false);
  symlinkSync(tmpdir(), join(dataDir, "link"));
  for (const key of ["../escape", "/etc/test", "link/escape"])
    await expect(local.put(key, Buffer.alloc(0))).rejects.toThrow();
});

it("serializes concurrent password rotations per user and releases on completion or error", async () => {
  const app = await start(headless);
  const signedIn = await app.auth.api.signInEmail({
    body: credentials,
    returnHeaders: true,
  });
  const cookie = signedIn.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const headers = new Headers({ cookie });
  const userId = signedIn.response.user.id;

  const first = runWithPasswordRotationLock(userId, () =>
    app.auth.api.changePassword({
      headers,
      body: {
        currentPassword: credentials.password,
        newPassword: "a brand new strong passphrase",
        revokeOtherSessions: true,
      },
    }),
  );

  const concurrent = await runWithPasswordRotationLock(userId, async () => "should-not-run");
  expect(concurrent).toEqual({ ok: false });

  const other = await runWithPasswordRotationLock("other-user", async () => "ok");
  expect(other).toEqual({ ok: true, value: "ok" });

  expect((await first).ok).toBe(true);

  await expect(
    runWithPasswordRotationLock(userId, async () => {
      throw new Error("boom");
    }),
  ).rejects.toThrow("boom");
  expect(await runWithPasswordRotationLock(userId, async () => "released")).toEqual({
    ok: true,
    value: "released",
  });

  await expect(app.auth.api.signInEmail({ body: credentials })).rejects.toThrow();
  const reSigned = await app.auth.api.signInEmail({
    body: { email: credentials.email, password: "a brand new strong passphrase" },
  });
  expect(reSigned.user.id).toBe(userId);
});
