import { createHmac } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TiptapDoc } from "../../shared/schema";
import {
  bootstrapPenria,
  buildCategoryTree,
  buildFontBundleCss,
  createPenriaHost,
  createReadCache,
  createSqliteRepositories,
  defaultMigrationsFolder,
  deriveVariableWeights,
  FontService,
  inspectFontBuffer,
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

// --- Synthetic SFNT / WOFF2 font builders for deterministic unit testing ---

function buildNameTable(entries: Record<number, string>): Uint8Array {
  const pairs = Object.entries(entries).map(([id, text]) => ({
    nameID: Number(id),
    bytes: Buffer.from(text, "utf16le").swap16(),
  }));
  const headerSize = 6 + pairs.length * 12;
  const totalStringBytes = pairs.reduce((sum, p) => sum + p.bytes.byteLength, 0);
  const out = Buffer.alloc(headerSize + totalStringBytes);
  out.writeUInt16BE(0, 0);
  out.writeUInt16BE(pairs.length, 2);
  out.writeUInt16BE(headerSize, 4);
  let strOffset = 0;
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i]!;
    const rec = 6 + i * 12;
    out.writeUInt16BE(3, rec); // Windows
    out.writeUInt16BE(1, rec + 2); // Unicode BMP
    out.writeUInt16BE(0x0409, rec + 4); // en-US
    out.writeUInt16BE(p.nameID, rec + 6);
    out.writeUInt16BE(p.bytes.byteLength, rec + 8);
    out.writeUInt16BE(strOffset, rec + 10);
    p.bytes.copy(out, headerSize + strOffset);
    strOffset += p.bytes.byteLength;
  }
  return new Uint8Array(out);
}

function buildOs2Table(usWeightClass: number): Uint8Array {
  const buf = Buffer.alloc(78);
  buf.writeUInt16BE(4, 0); // version
  buf.writeUInt16BE(usWeightClass, 4);
  return new Uint8Array(buf);
}

function buildFvarTable(params: {
  min: number;
  def: number;
  max: number;
  instances?: { nameID: number; weight: number }[];
}): Uint8Array {
  const instances = params.instances ?? [];
  const axisSize = 20;
  const instanceSize = 8; // subfamilyNameID (2) + flags (2) + 1 axis coord (4)
  const axesOffset = 16;
  const buf = Buffer.alloc(axesOffset + axisSize + instances.length * instanceSize);
  buf.writeUInt16BE(1, 0); // majorVersion
  buf.writeUInt16BE(0, 2); // minorVersion
  buf.writeUInt16BE(axesOffset, 4);
  buf.writeUInt16BE(2, 6);
  buf.writeUInt16BE(1, 8); // axisCount
  buf.writeUInt16BE(axisSize, 10);
  buf.writeUInt16BE(instances.length, 12);
  buf.writeUInt16BE(instanceSize, 14);

  buf.write("wght", axesOffset, 4, "ascii");
  buf.writeInt32BE(Math.round(params.min * 65536), axesOffset + 4);
  buf.writeInt32BE(Math.round(params.def * 65536), axesOffset + 8);
  buf.writeInt32BE(Math.round(params.max * 65536), axesOffset + 12);

  for (let i = 0; i < instances.length; i++) {
    const inst = instances[i]!;
    const rec = axesOffset + axisSize + i * instanceSize;
    buf.writeUInt16BE(inst.nameID, rec);
    buf.writeUInt16BE(0, rec + 2);
    buf.writeInt32BE(Math.round(inst.weight * 65536), rec + 4);
  }
  return new Uint8Array(buf);
}

function buildSfntFont(flavor: "ttf" | "otf", tables: Record<string, Uint8Array>): Uint8Array {
  const entries = Object.entries(tables).sort(([a], [b]) => a.localeCompare(b));
  const dirSize = 12 + entries.length * 16;
  let totalSize = dirSize;
  const offsets: number[] = [];
  for (const [, data] of entries) {
    offsets.push(totalSize);
    totalSize += (data.byteLength + 3) & ~3;
  }
  const out = Buffer.alloc(totalSize);
  if (flavor === "otf") {
    out.write("OTTO", 0, 4, "ascii");
  } else {
    out.writeUInt32BE(0x00010000, 0);
  }
  out.writeUInt16BE(entries.length, 4);
  for (let i = 0; i < entries.length; i++) {
    const [tag, data] = entries[i]!;
    const rec = 12 + i * 16;
    out.write(tag, rec, 4, "ascii");
    out.writeUInt32BE(offsets[i]!, rec + 8);
    out.writeUInt32BE(data.byteLength, rec + 12);
    Buffer.from(data).copy(out, offsets[i]!);
  }
  return new Uint8Array(out);
}

function encodeUIntBase128(value: number): number[] {
  const bytes: number[] = [value & 0x7f];
  let v = value >>> 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  return bytes;
}

function buildWoff2Font(tables: { knownTagIndex: number; data: Uint8Array }[]): Uint8Array {
  const rawStream = Buffer.concat(tables.map((t) => Buffer.from(t.data)));
  const compressed = brotliCompressSync(rawStream);
  const dirBytes: number[] = [];
  for (const t of tables) {
    dirBytes.push(t.knownTagIndex & 0x3f); // transformVersion = 0 (untransformed)
    dirBytes.push(...encodeUIntBase128(t.data.byteLength));
  }
  const dirBuf = Buffer.from(dirBytes);
  const header = Buffer.alloc(48);
  header.write("wOF2", 0, 4, "ascii");
  header.writeUInt32BE(0x00010000, 4);
  header.writeUInt32BE(48 + dirBuf.byteLength + compressed.byteLength, 8);
  header.writeUInt16BE(tables.length, 12);
  header.writeUInt32BE(compressed.byteLength, 20);
  return new Uint8Array(Buffer.concat([header, dirBuf, compressed]));
}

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

describe("Custom font parsing, sharding, and delivery", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), "penria-test-font-"));
  });

  afterEach(() => {
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("ignores OS/2.usWeightClass for static fonts and maps non-standard fvar wght axes (TTF, OTF, WOFF2)", () => {
    const staticTtf = buildSfntFont("ttf", {
      name: buildNameTable({ 1: "HanaMinA" }),
      "OS/2": buildOs2Table(500),
    });
    const inspectedStatic = inspectFontBuffer(staticTtf);
    expect(inspectedStatic).toEqual({
      format: "ttf",
      familyName: "HanaMinA",
      isVariable: false,
      weightRange: null,
      defaultWeight: null,
      defaultWeights: null,
      instances: [],
    });

    const staticCss = buildFontBundleCss({
      fontFamily: "Penria Custom Reading",
      shards: [{ fileName: "chunk-0.woff2", unicodeRange: "U+0020-007F" }],
      weightRange: null,
    });
    expect(staticCss).toContain('font-family: "Penria Custom Reading"');
    expect(staticCss).not.toContain("font-weight:");

    const misansVf = buildSfntFont("otf", {
      name: buildNameTable({
        16: "MiSans VF",
        256: "Thin",
        257: "Light",
        258: "Regular",
        259: "Medium",
        260: "SemiBold",
        261: "Bold",
        262: "Heavy",
      }),
      fvar: buildFvarTable({
        min: 150,
        def: 330,
        max: 700,
        instances: [
          { nameID: 256, weight: 150 },
          { nameID: 257, weight: 250 },
          { nameID: 258, weight: 330 },
          { nameID: 259, weight: 380 },
          { nameID: 260, weight: 520 },
          { nameID: 261, weight: 630 },
          { nameID: 262, weight: 700 },
        ],
      }),
    });
    const inspectedVf = inspectFontBuffer(misansVf);
    expect(inspectedVf.format).toBe("otf");
    expect(inspectedVf.familyName).toBe("MiSans VF");
    expect(inspectedVf.isVariable).toBe(true);
    expect(inspectedVf.weightRange).toEqual([150, 700]);
    expect(inspectedVf.defaultWeights).toEqual({
      light: 250,
      regular: 330,
      medium: 380,
      semibold: 520,
      bold: 630,
    });

    const varCss = buildFontBundleCss({
      fontFamily: "Penria Custom UI",
      shards: [{ fileName: "chunk-0.woff2", unicodeRange: "U+0020-007F" }],
      weightRange: inspectedVf.weightRange,
    });
    expect(varCss).toContain("font-weight: 150 700;");

    const woff2Vf = buildWoff2Font([
      {
        knownTagIndex: 5,
        data: buildNameTable({ 1: "Inter Variable", 256: "Regular", 257: "Bold" }),
      },
      {
        knownTagIndex: 47,
        data: buildFvarTable({
          min: 100,
          def: 400,
          max: 900,
          instances: [
            { nameID: 256, weight: 400 },
            { nameID: 257, weight: 700 },
          ],
        }),
      },
    ]);
    const inspectedWoff2 = inspectFontBuffer(woff2Vf);
    expect(inspectedWoff2.format).toBe("woff2");
    expect(inspectedWoff2.familyName).toBe("Inter Variable");
    expect(inspectedWoff2.isVariable).toBe(true);
    expect(inspectedWoff2.weightRange).toEqual([100, 900]);
    expect(deriveVariableWeights({ min: 100, default: 400, max: 900 }).defaultWeights.regular).toBe(
      400,
    );

    expect(() =>
      inspectFontBuffer(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0])),
    ).toThrow(expect.objectContaining({ code: "invalid_font", status: 400 }));
  });

  function fontFixture() {
    const sqlite = openSqlite(join(dataDir, "penria.db"));
    sqlite.migrate(defaultMigrationsFolder());
    const repos = createSqliteRepositories(sqlite.db);
    const settings = new SettingsService(repos.settings, {
      locked: false,
      title: "Penria",
      description: "",
      defaultLocale: "zh-CN",
      head: {},
    });

    const fontsDir = join(dataDir, "fonts");
    const mockSplitter = async () => [
      {
        fileName: "shard-a.woff2",
        unicodeRange: "U+0020-007F",
        data: new Uint8Array([1, 2, 3, 4]),
      },
      {
        fileName: "shard-b.woff2",
        unicodeRange: "U+4E00-4E10",
        data: new Uint8Array([5, 6, 7, 8]),
      },
    ];
    const fontService = new FontService(fontsDir, settings, mockSplitter);

    return { sqlite, settings, fontsDir, fontService };
  }

  it("rejects stale save and reset after a font is replaced or removed", async ({
    onTestFinished,
  }) => {
    const { sqlite, settings, fontService } = fontFixture();
    onTestFinished(() => sqlite.close());
    const bytes = buildSfntFont("ttf", {
      name: buildNameTable({ 1: "Variable" }),
      fvar: buildFvarTable({ min: 100, def: 400, max: 900 }),
    });
    const original = await fontService.upload("ui", bytes, "original.ttf");
    const replacement = await fontService.upload("ui", bytes, "replacement.ttf");
    const expectedBundleId = original.font.bundleId;
    for (const changes of [
      { resetToDefaults: true as const },
      { weights: { light: 200, regular: 300, medium: 400, semibold: 500, bold: 600 } },
    ]) {
      await expect(
        fontService.updateWeights("ui", { ...changes, expectedBundleId }),
      ).rejects.toMatchObject({
        code: "font_bundle_conflict",
        status: 409,
        currentFont: replacement.font,
      });
    }
    await expect(fontService.remove("ui", expectedBundleId)).rejects.toMatchObject({
      status: 409,
      code: "font_bundle_conflict",
      currentFont: replacement.font,
    });
    expect((await settings.getFresh()).fonts.ui).toEqual(replacement.font);
    expect(await fontService.readAsset(replacement.font.bundleId, "result.css")).not.toBeNull();
    await fontService.remove("ui", replacement.font.bundleId);
    await expect(fontService.remove("ui", replacement.font.bundleId)).rejects.toMatchObject({
      status: 409,
      currentFont: null,
    });
    await expect(
      fontService.updateWeights("ui", { expectedBundleId, resetToDefaults: true }),
    ).rejects.toMatchObject({
      code: "font_bundle_conflict",
      status: 409,
      currentFont: null,
    });
  });

  it("reuses one uploaded bundle across reading and ui slots with ref-counted cleanup", async ({
    onTestFinished,
  }) => {
    const { sqlite, settings, fontService } = fontFixture();
    onTestFinished(() => sqlite.close());
    const bytes = buildSfntFont("ttf", {
      name: buildNameTable({ 1: "Shared Sans" }),
      fvar: buildFvarTable({ min: 100, def: 400, max: 900 }),
    });

    const uploaded = await fontService.upload("reading", bytes, "shared.ttf", {
      applyToBoth: true,
    });
    const sharedId = uploaded.font.bundleId;
    expect(uploaded.fonts.reading).toMatchObject({ source: "upload", bundleId: sharedId });
    expect(uploaded.fonts.ui).toMatchObject({ source: "upload", bundleId: sharedId });

    // Removing one slot keeps shared bundle assets intact while the other slot references it.
    await fontService.remove("ui", sharedId);
    expect((await settings.getFresh()).fonts.ui).toBeNull();
    expect(await fontService.readAsset(sharedId, "result.css")).not.toBeNull();

    // One-click reuse points ui back to reading's bundle without re-uploading.
    const reused = await fontService.reuse("ui", "reading", sharedId);
    expect(reused.font).toMatchObject({ source: "upload", bundleId: sharedId });
    expect(reused.fonts.ui).toMatchObject({ source: "upload", bundleId: sharedId });

    // Cleaning both slots removes the bundle from disk.
    await fontService.remove("reading", sharedId);
    expect(await fontService.readAsset(sharedId, "result.css")).not.toBeNull();
    await fontService.remove("ui", sharedId);
    expect(await fontService.readAsset(sharedId, "result.css")).toBeNull();
  });

  it("sets manual font family names, supports reuse & applyToBoth, and cleans up replaced uploads", async ({
    onTestFinished,
  }) => {
    const { sqlite, settings, fontService } = fontFixture();
    onTestFinished(() => sqlite.close());
    const bytes = buildSfntFont("ttf", {
      name: buildNameTable({ 1: "Uploaded" }),
    });

    const uploaded = await fontService.upload("reading", bytes, "uploaded.ttf", {
      applyToBoth: true,
    });
    const bundleId = uploaded.font.bundleId;

    // Switching only reading to a manual font keeps the shared bundle alive for ui.
    const manualReading = await fontService.setManual("reading", {
      fontFamily: '"Songti SC", Georgia, serif',
    });
    expect(manualReading.font).toMatchObject({
      source: "manual",
      fontFamily: "Songti SC, Georgia, serif",
    });
    expect(await fontService.readAsset(bundleId, "result.css")).not.toBeNull();

    // Reusing manual reading font onto ui drops the last reference to the uploaded bundle.
    const reusedManual = await fontService.reuse("ui", "reading");
    expect(reusedManual.font).toMatchObject({
      source: "manual",
      fontFamily: "Songti SC, Georgia, serif",
    });
    expect(await fontService.readAsset(bundleId, "result.css")).toBeNull();

    // Weight tuning is rejected for manual fonts; invalid CSS syntax is rejected.
    await expect(
      fontService.updateWeights("reading", {
        weights: { light: 300, regular: 400, medium: 500, semibold: 600, bold: 700 },
      }),
    ).rejects.toMatchObject({ code: "static_font_weights", status: 400 });
    await expect(
      fontService.setManual("reading", { fontFamily: "Foo; background: red" }),
    ).rejects.toThrow();

    // applyToBoth sets both slots at once, and remove restores default cleanly.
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
    expect((await settings.getFresh()).fonts.reading).toBeNull();
    expect((await settings.getFresh()).fonts.ui).toMatchObject({
      source: "manual",
      fontFamily: "PingFang SC, sans-serif",
    });
  });

  it("uploads independent reading/ui slots, persists weights, enforces traversal checks, and shards real font with cn-font-split", async () => {
    const { sqlite, settings, fontsDir, fontService } = fontFixture();

    const staticFont = buildSfntFont("ttf", {
      name: buildNameTable({ 1: "HanaMinA" }),
      "OS/2": buildOs2Table(500),
    });
    const readingRes = await fontService.upload("reading", staticFont, "HanaMinA.ttf");
    expect(readingRes.font.isVariable).toBe(false);
    expect(readingRes.font.fontFamily).toBe("Penria Custom Reading");
    expect(readingRes.font.chunkCount).toBe(2);
    expect(readingRes.fonts.ui).toBeNull();

    const cssAsset = await fontService.readAsset(readingRes.font.bundleId, "result.css");
    expect(cssAsset?.contentType).toBe("text/css; charset=utf-8");
    expect(Buffer.from(cssAsset!.bytes).toString("utf8")).not.toContain("font-weight:");
    expect(await fontService.readAsset(readingRes.font.bundleId, "shard-a.woff2")).toMatchObject({
      contentType: "font/woff2",
    });
    expect(await fontService.readAsset("../etc", "result.css")).toBeNull();
    expect(await fontService.readAsset(readingRes.font.bundleId, "../../.secret")).toBeNull();
    expect(await fontService.readAsset(readingRes.font.bundleId, "index.proto")).toBeNull();

    await expect(
      fontService.updateWeights("reading", {
        weights: { light: 300, regular: 400, medium: 500, semibold: 600, bold: 700 },
      }),
    ).rejects.toMatchObject({ code: "static_font_weights", status: 400 });

    const varFont = buildSfntFont("ttf", {
      name: buildNameTable({ 16: "MiSans VF", 256: "Light", 257: "Regular", 258: "Bold" }),
      fvar: buildFvarTable({
        min: 150,
        def: 330,
        max: 700,
        instances: [
          { nameID: 256, weight: 250 },
          { nameID: 257, weight: 330 },
          { nameID: 258, weight: 630 },
        ],
      }),
    });
    const uiRes = await fontService.upload("ui", varFont, "MiSansVF.ttf");
    expect(uiRes.font.isVariable).toBe(true);
    expect(uiRes.font.weightRange).toEqual([150, 700]);
    expect(uiRes.fonts.reading).toMatchObject({
      source: "upload",
      bundleId: readingRes.font.bundleId,
    });
    const uiCss = await fontService.readAsset(uiRes.font.bundleId, "result.css");
    expect(Buffer.from(uiCss!.bytes).toString("utf8")).toContain("font-weight: 150 700;");

    await expect(
      fontService.updateWeights("ui", {
        weights: { light: 100, regular: 330, medium: 400, semibold: 500, bold: 650 },
      }),
    ).rejects.toMatchObject({ code: "invalid_weight_range", status: 422 });

    const tuned = await fontService.updateWeights("ui", {
      expectedBundleId: uiRes.font.bundleId,
      weights: { light: 220, regular: 340, medium: 420, semibold: 540, bold: 660 },
    });
    expect(tuned.font.weights?.regular).toBe(340);

    const reset = await fontService.updateWeights("ui", {
      resetToDefaults: true,
      expectedBundleId: uiRes.font.bundleId,
    });
    expect(reset.font.weights).toEqual(uiRes.font.defaultWeights);

    const publicSettings = await settings.getPublic();
    expect(publicSettings.fonts.reading).toMatchObject({
      source: "upload",
      cssUrl: `/api/fonts/${readingRes.font.bundleId}/result.css`,
    });
    expect(publicSettings.fonts.ui).toMatchObject({
      source: "upload",
      cssUrl: `/api/fonts/${uiRes.font.bundleId}/result.css`,
    });

    await fontService.remove("reading");
    expect(existsSync(join(fontsDir, readingRes.font.bundleId))).toBe(false);
    expect((await settings.getPublic()).fonts.reading).toBeNull();
    expect((await settings.getPublic()).fonts.ui).toMatchObject({
      source: "upload",
      bundleId: uiRes.font.bundleId,
    });

    const systemTtf = [
      "/System/Library/Fonts/Supplemental/Arial.ttf",
      "/System/Library/Fonts/Supplemental/Georgia.ttf",
      "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ].find(existsSync);
    if (systemTtf) {
      const realFontService = new FontService(fontsDir, settings);
      const realBytes = new Uint8Array(readFileSync(systemTtf));
      const realUploaded = await realFontService.upload("reading", realBytes, "system-test.ttf");
      expect(realUploaded.font.chunkCount).toBeGreaterThan(0);
      const realCss = await realFontService.readAsset(realUploaded.font.bundleId, "result.css");
      const cssStr = Buffer.from(realCss!.bytes).toString("utf8");
      expect(cssStr).toContain("@font-face");
      expect(cssStr).toContain('font-family: "Penria Custom Reading"');
      expect(cssStr).not.toContain("font-weight:");
    }

    await sqlite.close();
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
