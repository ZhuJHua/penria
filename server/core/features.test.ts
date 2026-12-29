import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TiptapDoc } from "../../shared/schema";
import {
  bootstrapPenria,
  buildCategoryTree,
  createPenriaHost,
  createReadCache,
  createSqliteRepositories,
  defaultMigrationsFolder,
  FontService,
  inspectSqliteDatabase,
  LocalStorageProvider,
  MiniSearchProvider,
  openSqlite,
  PostService,
  SettingsService,
} from "./index";

const sampleDoc: TiptapDoc = {
  type: "doc",
  attrs: { v: 3 },
  content: [{ type: "paragraph", content: [{ type: "text", text: "Penria body content" }] }],
};

// RFC 6238 TOTP helper matching Better Auth's 6-digit SHA-1 TOTP.
function generateTotpCode(base32Secret: string, nowMs = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of base32Secret.toUpperCase().replace(/[^A-Z2-7]/g, "")) {
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  }
  const keyBytes = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(nowMs / 30_000)));
  const digest = createHmac("sha1", keyBytes).update(counter).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary =
    ((digest[offset]! & 0x7f) << 24) |
    ((digest[offset + 1]! & 0xff) << 16) |
    ((digest[offset + 2]! & 0xff) << 8) |
    (digest[offset + 3]! & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

describe("Category tree and descendant aggregation", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), "penria-test-cat-"));
  });

  afterEach(() => {
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("enforces max depth 3 across reparenting, aggregates descendant posts, and builds tree", async () => {
    const sqlite = openSqlite(join(dataDir, "penria.db"));
    sqlite.migrate(defaultMigrationsFolder());
    const repos = createSqliteRepositories(sqlite.db);
    const adminId = await repos.admins.claim({ name: "Editor", email: "cat@example.com" }, "hash");
    const storage = new LocalStorageProvider(join(dataDir, "uploads"));
    const search = new MiniSearchProvider();
    const posts = new PostService(repos, storage, search, "http://localhost:3000");

    const rootA = await repos.taxonomy.createCategory({ name: "Essays", slug: "essays" });
    const childA1 = await repos.taxonomy.createCategory({
      name: "Craft",
      slug: "craft",
      parentId: rootA.id,
    });
    const grandA1a = await repos.taxonomy.createCategory({
      name: "Typography",
      slug: "typography",
      parentId: childA1.id,
    });

    const rootB = await repos.taxonomy.createCategory({ name: "Notes", slug: "notes" });
    const childB1 = await repos.taxonomy.createCategory({
      name: "Reading",
      slug: "reading",
      parentId: rootB.id,
    });

    await expect(
      repos.taxonomy.updateCategory(rootB.id, { parentId: childA1.id }),
    ).rejects.toMatchObject({ code: "category_max_depth", status: 400 });

    const movedB = await repos.taxonomy.updateCategory(rootB.id, { parentId: rootA.id });
    expect(movedB?.parentId).toBe(rootA.id);

    await posts.create(adminId, {
      title: "Root Essay",
      slug: "root-essay",
      excerpt: "",
      categoryId: rootA.id,
      contentJson: sampleDoc,
      status: "published",
      allowComments: true,
      pinned: false,
    });
    await posts.create(adminId, {
      title: "Type Study",
      slug: "type-study",
      excerpt: "",
      categoryId: grandA1a.id,
      contentJson: sampleDoc,
      status: "published",
      allowComments: true,
      pinned: false,
    });
    await posts.create(adminId, {
      title: "Reading Note",
      slug: "reading-note",
      excerpt: "",
      categoryId: childB1.id,
      contentJson: sampleDoc,
      status: "published",
      allowComments: true,
      pinned: false,
    });
    await posts.create(adminId, {
      title: "Draft Craft",
      slug: "draft-craft",
      excerpt: "",
      categoryId: childA1.id,
      contentJson: sampleDoc,
      status: "draft",
      allowComments: true,
      pinned: false,
    });

    const flat = await repos.taxonomy.listCategoriesWithCounts({ publishedOnly: true });
    const tree = buildCategoryTree(flat);
    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({
      slug: "essays",
      depth: 1,
      directPostCount: 1,
      totalPostCount: 3,
    });
    expect(tree[0]!.children.map((c) => c.slug).sort()).toEqual(["craft", "notes"]);

    const rootPage = await posts.listPublicByCategorySlug("essays");
    expect(rootPage).not.toBeNull();
    expect(rootPage!.ancestors).toEqual([]);
    expect(rootPage!.children).toHaveLength(2);
    expect(rootPage!.posts.map((p) => p.slug).sort()).toEqual([
      "reading-note",
      "root-essay",
      "type-study",
    ]);

    const grandPage = await posts.listPublicByCategorySlug("typography");
    expect(grandPage!.ancestors.map((a) => a.slug)).toEqual(["essays", "craft"]);
    expect(grandPage!.posts.map((p) => p.slug)).toEqual(["type-study"]);

    expect(await repos.taxonomy.deleteCategory(childA1.id)).toBe(true);
    expect((await repos.taxonomy.findCategoryById(grandA1a.id))?.parentId).toBeNull();

    await sqlite.close();
  });
});

describe("Two-factor authentication, passkeys, and emergency reset", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), "penria-test-2fa-"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("enables & verifies TOTP 2FA, exposes passkey options, flags hasTwoFactor in setup probe, and resets via PENRIA_RESET_2FA=true", async () => {
    const password = "strong-admin-password-123";
    const rt = await bootstrapPenria({
      dataDir,
      env: {
        PENRIA_ADMIN_EMAIL: "owner@example.com",
        PENRIA_ADMIN_PASSWORD: password,
        PENRIA_BASE_URL: "http://localhost:3000",
      },
    });

    const signInRes = await rt.auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "owner@example.com", password }),
      }),
    );
    expect(signInRes.status).toBe(200);
    const cookie = signInRes.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    const authHeaders = new Headers({ cookie, origin: "http://localhost:3000" });

    const regOptions = await rt.auth.api.generatePasskeyRegistrationOptions({
      headers: authHeaders,
    });
    expect(regOptions.rp.id).toBe("localhost");
    expect(regOptions.challenge).toBeTruthy();

    const enabled = await rt.auth.api.enableTwoFactor({
      headers: authHeaders,
      body: { password },
    });
    if (!("totpURI" in enabled)) {
      throw new Error("Expected TOTP 2FA enablement response");
    }
    expect(enabled.totpURI).toContain("otpauth://totp/");
    expect(enabled.backupCodes.length).toBeGreaterThanOrEqual(8);

    const secret = new URL(enabled.totpURI).searchParams.get("secret")!;
    const verifyRes = await rt.auth.handler(
      new Request("http://localhost:3000/api/auth/two-factor/verify-totp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie,
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ code: generateTotpCode(secret) }),
      }),
    );
    expect(verifyRes.status).toBe(200);

    const admin = (await rt.repositories.admins.findPrimaryAdmin())!;
    expect(admin.twoFactorEnabled).toBe(true);

    const viewed = await rt.auth.api.viewBackupCodes({ body: { userId: admin.id } });
    expect(viewed.backupCodes).toHaveLength(enabled.backupCodes.length);

    await rt.shutdown();

    const probeBefore = inspectSqliteDatabase(join(dataDir, "penria.db"));
    expect(probeBefore).toMatchObject({
      ok: true,
      status: "existing_penria_admin",
      existingSite: { hasTwoFactor: true },
    });

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const resetRt = await bootstrapPenria({
      dataDir,
      env: { PENRIA_RESET_2FA: "true", PENRIA_BASE_URL: "http://localhost:3000" },
    });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("PENRIA_RESET_2FA=true"));
    expect((await resetRt.repositories.admins.findPrimaryAdmin())?.twoFactorEnabled).toBe(false);
    await resetRt.shutdown();

    const probeAfter = inspectSqliteDatabase(join(dataDir, "penria.db"));
    expect(probeAfter.existingSite?.hasTwoFactor).toBe(false);

    const hostDir = mkdtempSync(join(tmpdir(), "penria-host-2fa-"));
    try {
      vi.spyOn(console, "log").mockImplementation(() => {});
      const h = await createPenriaHost({ dataDir: hostDir, env: {} });
      expect(h.getSetupState().setupRequired).toBe(true);
      await h.shutdown();
    } finally {
      rmSync(hostDir, { recursive: true, force: true });
    }
  });
});

describe("Public read cache", () => {
  it("shares one load, retries failures, and never keeps a load that a write overtook", async () => {
    const cache = createReadCache();
    const load = vi.fn(async () => 1);
    expect(await Promise.all([cache.getOrLoad("k", load), cache.getOrLoad("k", load)])).toEqual([
      1, 1,
    ]);
    expect(load).toHaveBeenCalledTimes(1);

    cache.clear();
    await expect(cache.getOrLoad("k", () => Promise.reject(new Error("db")))).rejects.toThrow("db");

    const stale = Promise.withResolvers<number>();
    const overtaken = cache.getOrLoad("k", () => stale.promise);
    cache.clear();
    expect(await cache.getOrLoad("k", async () => 2)).toBe(2);
    stale.resolve(1);
    expect(await overtaken).toBe(1);
    expect(await cache.getOrLoad("k", load)).toBe(2);
  });

  it("refreshes cached stats and taxonomy on writes and when a scheduled post goes live", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "penria-test-cache-"));
    const app = await bootstrapPenria({
      dataDir,
      env: {
        PENRIA_ADMIN_EMAIL: "cache@example.com",
        PENRIA_ADMIN_PASSWORD: "cache-password-123",
      },
    });
    try {
      const admin = (await app.repositories.admins.findPrimaryAdmin())!;
      expect((await app.taxonomy.getPublic()).categories).toEqual([]);
      const category = await app.taxonomy.createCategory({
        name: "Essays",
        description: "",
        sortOrder: 0,
      });
      expect(category.slug).toBe("essays");
      const cached = await app.taxonomy.getPublic();
      expect(cached.categories).toHaveLength(1);
      await expect(app.taxonomy.createTag({ name: "Unused" })).resolves.toMatchObject({
        slug: "unused",
      });
      expect((await app.taxonomy.listAdmin()).tags).toMatchObject([{ slug: "unused" }]);
      const refreshed = await app.taxonomy.getPublic();
      expect(refreshed.tags).toEqual([]);
      expect(refreshed).not.toBe(cached);
      await expect(app.taxonomy.deleteTag("missing")).rejects.toMatchObject({ code: "not_found" });
      expect(await app.taxonomy.getPublic()).toBe(refreshed);
      const counts = async () => ({
        posts: (await app.posts.getPublishedStats()).totalPosts,
        inCategory: (await app.taxonomy.getPublic()).categories[0]?.postCount,
      });
      expect(await counts()).toEqual({ posts: 0, inCategory: 0 });

      const input = {
        excerpt: "",
        contentJson: sampleDoc,
        categoryId: category.id,
        status: "published" as const,
        allowComments: true,
        pinned: false,
      };
      const live = await app.posts.create(admin.id, { ...input, title: "Live", slug: "live" });
      expect(await counts()).toEqual({ posts: 1, inCategory: 1 });
      await app.posts.create(admin.id, {
        ...input,
        title: "Later",
        slug: "later",
        publishedAt: new Date(Date.now() + 60_000).toISOString(),
      });
      expect(await counts()).toEqual({ posts: 1, inCategory: 1 });

      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61_000 });
      expect(await counts()).toEqual({ posts: 2, inCategory: 2 });
      await app.posts.withdraw(live.id);
      expect(await counts()).toEqual({ posts: 1, inCategory: 1 });
    } finally {
      vi.useRealTimers();
      await app.shutdown();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it("caches settings until a write and sanitizes footerHtml once on write/load", async () => {
    const readCache = createReadCache();
    const sqlite = openSqlite(":memory:");
    try {
      sqlite.migrate();
      const repos = createSqliteRepositories(sqlite.db);
      const settingsService = new SettingsService(
        repos.settings,
        { locked: false, title: "Penria", description: "", defaultLocale: "zh-CN", head: {} },
        readCache,
      );
      const getAll = vi.spyOn(repos.settings, "getAll");
      await settingsService.get();
      await settingsService.get();
      expect(getAll).toHaveBeenCalledTimes(1);
      await settingsService.update({ title: "Penria Press" });
      expect((await settingsService.get()).title).toBe("Penria Press");

      await settingsService.update({
        footerHtml:
          '<script>alert(1)</script><a href="https://example.com" target="_blank">ICP</a>',
      });
      const storedRaw = await repos.settings.getAll();
      expect(storedRaw.footerHtml).toBe(
        '<a href="https://example.com" target="_blank" rel="noopener noreferrer">ICP</a>',
      );
      expect((await settingsService.getPublic()).footerHtml).toBe(
        '<a href="https://example.com" target="_blank" rel="noopener noreferrer">ICP</a>',
      );

      // Legacy or out-of-band unsanitized DB rows are still sanitized on load.
      await repos.settings.setMany({
        footerHtml: '<img src="https://example.com/a.png" onerror="alert(1)" />',
      });
      readCache.clear();
      expect((await settingsService.getPublic()).footerHtml).toBe(
        '<img src="https://example.com/a.png" loading="lazy" />',
      );

      // Near-limit raw footerHtml that expands past 4,000 chars after sanitization round-trips cleanly.
      const nearLimitFooter = Array.from(
        { length: 50 },
        (_, i) =>
          `<a href="https://example.com/${i}" target="_blank">L${i}</a><img src="/i/${i}.png" />`,
      ).join("");
      expect(nearLimitFooter.length).toBeLessThanOrEqual(4000);
      const updated = await settingsService.update({ footerHtml: nearLimitFooter });
      expect(updated.footerHtml.length).toBeGreaterThan(4000);
      expect((await settingsService.getFresh()).footerHtml).toBe(updated.footerHtml);
    } finally {
      await sqlite.close();
    }
  });
});

describe("Custom manual font-family settings", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), "penria-test-font-"));
  });

  afterEach(() => {
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("sets, reuses, applies across slots, removes, and drops retired upload records on read", async ({
    onTestFinished,
  }) => {
    const sqlite = openSqlite(join(dataDir, "penria.db"));
    onTestFinished(() => sqlite.close());
    sqlite.migrate(defaultMigrationsFolder());
    const repos = createSqliteRepositories(sqlite.db);
    const settings = new SettingsService(repos.settings, {
      locked: false,
      title: "Penria",
      description: "",
      defaultLocale: "zh-CN",
      head: {},
    });
    const fontService = new FontService(settings);

    // Existing DB rows from older versions with uploaded font slots coerce cleanly to null while keeping manual slots.
    await repos.settings.setMany({
      fonts: {
        reading: {
          source: "upload",
          bundleId: "abc1234567",
          cssUrl: "/api/fonts/abc1234567/result.css",
          fontFamily: "Penria Custom Reading",
          originalName: "Legacy.ttf",
          format: "ttf",
          isVariable: false,
          weightRange: null,
          defaultWeight: null,
          defaultWeights: null,
          weights: null,
          instances: [],
          chunkCount: 2,
          totalBytes: 1024,
          avgChunkBytes: 512,
          uploadedAt: "2026-04-01T00:00:00.000Z",
        },
        ui: {
          source: "manual",
          fontFamily: "Inter, sans-serif",
          updatedAt: "2026-04-02T00:00:00.000Z",
        },
      },
    });
    expect(await settings.getFresh()).toMatchObject({
      fonts: {
        reading: null,
        ui: { source: "manual", fontFamily: "Inter, sans-serif" },
      },
    });

    const manualReading = await fontService.setManual("reading", {
      fontFamily: '"Songti SC", Georgia, serif',
    });
    expect(manualReading.font).toMatchObject({
      source: "manual",
      fontFamily: "Songti SC, Georgia, serif",
    });

    const reusedManual = await fontService.reuse("ui", "reading");
    expect(reusedManual.font).toMatchObject({
      source: "manual",
      fontFamily: "Songti SC, Georgia, serif",
    });

    await expect(
      fontService.setManual("reading", { fontFamily: "Foo; background: red" }),
    ).rejects.toThrow();
    await expect(fontService.reuse("reading", "reading")).rejects.toMatchObject({
      code: "invalid_slot",
      status: 400,
    });

    const both = await fontService.setManual("ui", {
      fontFamily: "PingFang SC, sans-serif",
      applyToBoth: true,
    });
    expect(both.fonts.reading).toMatchObject({
      source: "manual",
      fontFamily: "PingFang SC, sans-serif",
    });
    expect(both.fonts.ui).toMatchObject({
      source: "manual",
      fontFamily: "PingFang SC, sans-serif",
    });

    await fontService.remove("reading");
    expect((await settings.getPublic()).fonts.reading).toBeNull();
    expect((await settings.getPublic()).fonts.ui).toMatchObject({
      source: "manual",
      fontFamily: "PingFang SC, sans-serif",
    });

    await expect(fontService.reuse("ui", "reading")).rejects.toMatchObject({
      code: "font_not_configured",
      status: 404,
    });
  });
});

describe("Public site statistics", () => {
  it("computes public site stats without leaking private, unlisted, or password-locked comments/moments", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "penria-site-stats-"));
    try {
      const rt = await bootstrapPenria({
        dataDir,
        env: {
          PENRIA_AUTH_SECRET: "0123456789abcdef0123456789abcdef",
          PENRIA_BASE_URL: "http://127.0.0.1:3000",
        },
      });
      try {
        const adminId = await rt.repositories.admins.claim(
          { name: "Admin", email: "admin@example.com" },
          "hash",
        );

        await rt.settings.update({ startedAt: "2023-01-20" });
        expect((await rt.settings.getPublic()).startedAt).toBe("2023-01-20");

        const publicPost = await rt.posts.create(adminId, {
          title: "Public Post",
          slug: "public-post",
          excerpt: "",
          contentJson: sampleDoc,
          status: "published",
          visibility: "public",
          allowComments: true,
          pinned: false,
        });
        const lockedPost = await rt.posts.create(adminId, {
          title: "Locked Post",
          slug: "locked-post",
          excerpt: "",
          contentJson: sampleDoc,
          status: "published",
          visibility: "public",
          accessPassword: "secret-password",
          allowComments: true,
          pinned: false,
        });
        const privatePost = await rt.posts.create(adminId, {
          title: "Private Post",
          slug: "private-post",
          excerpt: "",
          contentJson: sampleDoc,
          status: "published",
          visibility: "private",
          allowComments: true,
          pinned: false,
        });
        const publishedPage = await rt.pages.create(adminId, {
          title: "Guestbook",
          slug: "guestbook",
          contentJson: sampleDoc,
          status: "published",
          allowComments: true,
        });
        const draftPage = await rt.pages.create(adminId, {
          title: "Draft Page",
          slug: "draft-page",
          contentJson: sampleDoc,
          status: "draft",
          allowComments: true,
        });

        await rt.repositories.comments.create({
          postId: publicPost.id,
          authorName: "Alice",
          contentMd: "Hi",
          contentHtml: "<p>Hi</p>",
          status: "approved",
          createdAt: new Date("2026-10-01T00:00:00Z"),
        });
        await rt.repositories.comments.create({
          postId: publicPost.id,
          authorName: "Pending",
          contentMd: "Wait",
          contentHtml: "<p>Wait</p>",
          status: "pending",
          createdAt: new Date("2026-12-01T00:00:00Z"),
        });
        await rt.repositories.comments.create({
          postId: lockedPost.id,
          authorName: "Secret Reader",
          contentMd: "Locked",
          contentHtml: "<p>Locked</p>",
          status: "approved",
          createdAt: new Date("2026-12-02T00:00:00Z"),
        });
        await rt.repositories.comments.create({
          postId: privatePost.id,
          authorName: "Owner",
          contentMd: "Private",
          contentHtml: "<p>Private</p>",
          status: "approved",
          createdAt: new Date("2026-12-03T00:00:00Z"),
        });
        await rt.repositories.comments.create({
          pageId: publishedPage.id,
          authorName: "Bob",
          contentMd: "Guestbook hi",
          contentHtml: "<p>Guestbook hi</p>",
          status: "approved",
          createdAt: new Date("2026-11-15T00:00:00Z"),
        });
        await rt.repositories.comments.create({
          pageId: draftPage.id,
          authorName: "Draft Visitor",
          contentMd: "Hidden",
          contentHtml: "<p>Hidden</p>",
          status: "approved",
          createdAt: new Date("2026-12-05T00:00:00Z"),
        });

        const commentStats = await rt.comments.getPublicApprovedStats();
        expect(commentStats).toEqual({
          totalComments: 2,
          latestCommentAt: "2026-11-15T00:00:00.000Z",
        });

        await rt.moments.create(adminId, {
          contentMd: "Public note",
          visibility: "public",
          tags: [],
          pinned: false,
        });
        const latestPublic = await rt.moments.getLatestPublicAt();
        expect(latestPublic).not.toBeNull();
        await new Promise((r) => setTimeout(r, 15));
        await rt.moments.create(adminId, {
          contentMd: "Private note",
          visibility: "private",
          tags: [],
          pinned: false,
        });
        expect(await rt.moments.getLatestPublicAt()).toBe(latestPublic);
      } finally {
        await rt.shutdown();
      }
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
