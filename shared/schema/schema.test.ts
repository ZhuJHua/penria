import { expect, test } from "vitest";
import { z } from "zod";
import {
  createCategorySchema,
  createCommentSchema,
  createMomentSchema,
  createPageSchema,
  createPostSchema,
  createTagSchema,
  customFontsSettingsSchema,
  defaultPenriaConfig,
  discardDraftSchema,
  draftSnapshotSchema,
  fontSlotSchema,
  generateConfigJsonSchema,
  meilisearchUrlSchema,
  pageSlugSchema,
  penriaConfigSchema,
  postgresConnectionInputSchema,
  postgresHostSchema,
  postVisibilitySchema,
  publicSearchQuerySchema,
  publishPostSchema,
  RESERVED_PAGE_SLUGS,
  setupCompleteSchema,
  setupStateResponseSchema,
  setupTestConnectionSchema,
  setupVerifyTokenSchema,
  siteSettingsSchema,
  slugSchema,
  sslModeSchema,
  taxonomySlugSchema,
  unlockPostSchema,
  updateCategorySchema,
  updateFontWeightsSchema,
  updateMomentSchema,
  updatePostDraftSchema,
  updateSiteSettingsSchema,
  updateTagSchema,
  validateTiptapDoc,
} from "./index";

const doc = {
  type: "doc",
  attrs: { v: 3 },
  content: [{ type: "paragraph", content: [{ type: "text", text: "中文🙂" }] }],
};

test("nested defaults and structured head are JSON Schema compatible", () => {
  expect(penriaConfigSchema.parse({ server: { port: 8080 } })).toEqual({
    ...defaultPenriaConfig,
    server: { ...defaultPenriaConfig.server, port: 8080 },
  });
  expect(defaultPenriaConfig).toMatchObject({
    database: { driver: "sqlite" },
    cache: { driver: "memory" },
    search: { driver: "minisearch" },
    storage: { driver: "local" },
    site: { defaultLocale: "zh-CN" },
  });
  expect(penriaConfigSchema.parse(defaultPenriaConfig)).toEqual(defaultPenriaConfig);
  const jsonSchema = generateConfigJsonSchema();
  expect(jsonSchema).toEqual(z.toJSONSchema(penriaConfigSchema, { io: "input" }));
  expect(jsonSchema.required).toBeUndefined();
  expect(
    penriaConfigSchema.parse({ cache: { driver: "redis", keyPrefix: "blog-a:" } }).cache.keyPrefix,
  ).toBe("blog-a:");
  expect(penriaConfigSchema.safeParse({ storage: { driver: "s3" } }).success).toBe(false);
  expect(penriaConfigSchema.safeParse({ site: { head: { script: "anything" } } }).success).toBe(
    false,
  );
});

test("returns a valid v3 document losslessly and reports unknown types at their position", () => {
  expect(validateTiptapDoc(doc)).toEqual({ success: true, data: doc });
  expect(
    validateTiptapDoc({ ...doc, content: [...doc.content, ...doc.content, { type: "unknown" }] }),
  ).toMatchObject({ success: false, error: { path: "$.content[2]" } });
  const invalid = {
    ...doc,
    content: [
      { type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "unknown" }] }] },
    ],
  };
  expect(validateTiptapDoc(invalid)).toMatchObject({
    error: { path: "$.content[0].content[0].marks[0]" },
  });
  expect(createPostSchema.safeParse({ contentJson: invalid }).error?.issues[0]?.path).toEqual([
    "contentJson",
    "content",
    0,
    "content",
    0,
    "marks",
    0,
  ]);
});

test("enforces depth, node count and UTF-8 byte limits inclusively", () => {
  const bytes = encodeURIComponent(JSON.stringify(doc)).replace(/%[0-9A-F]{2}/g, ".").length;
  expect(validateTiptapDoc(doc, { maxDepth: 2, maxNodes: 3, maxBytes: bytes }).success).toBe(true);
  for (const limit of [{ maxDepth: 1 }, { maxNodes: 2 }, { maxBytes: bytes - 1 }])
    expect(validateTiptapDoc(doc, limit).success).toBe(false);
});

test("rejects invalid spans, overlong code, incompatible marks and unsafe URLs", () => {
  for (const node of [
    { type: "codeBlock", content: [{ type: "text", text: "abc" }] },
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            { type: "tableCell", attrs: { colspan: 65 }, content: [{ type: "paragraph" }] },
          ],
        },
      ],
    },
    {
      type: "paragraph",
      content: [{ type: "text", text: "x", marks: [{ type: "code" }, { type: "bold" }] }],
    },
    { type: "image", attrs: { src: "javascript:bad" } },
  ])
    expect(validateTiptapDoc({ ...doc, content: [node] }, { maxCodeLength: 2 }).success).toBe(
      false,
    );
  let deep: Record<string, unknown> = { type: "paragraph" };
  for (let i = 0; i < 80; i++) deep = { type: "blockquote", content: [deep] };
  const deepDoc = { type: "doc", attrs: { v: 3 }, content: [deep] };
  expect(createPostSchema.safeParse({ contentJson: deepDoc }).success).toBe(false);
});

test("validates drafts, comments, and site settings boundaries", () => {
  const snap = draftSnapshotSchema.parse({
    title: "Draft title",
    slug: "draft-slug",
    excerpt: "Short summary",
    coverMediaId: null,
    categoryId: null,
    tagIds: [],
    publishedAt: "2026-12-28T09:00:00Z",
    allowComments: false,
    contentJson: doc,
  });
  expect(snap.slug).toBe("draft-slug");
  expect(snap.allowComments).toBe(false);

  const comment = createCommentSchema.parse({
    authorName: "Reader",
    authorEmail: "",
    authorUrl: "",
    contentMd: "Great post!",
    clientSubmissionId: "abc123def456",
  });
  expect(comment.authorEmail).toBeUndefined();
  expect(comment.authorUrl).toBeUndefined();
  expect(comment.clientSubmissionId).toBe("abc123def456");
  expect(
    createCommentSchema.safeParse({
      authorName: "Reader",
      authorUrl: "javascript:alert(1)",
      contentMd: "hi",
    }).success,
  ).toBe(false);
  expect(
    createCommentSchema.safeParse({
      authorName: "Reader",
      contentMd: "Hello",
      clientSubmissionId: "a".repeat(65),
    }).success,
  ).toBe(false);

  const settings = siteSettingsSchema.parse({});
  expect(settings).toMatchObject({
    caption: "",
    slugStrategy: "short-id",
    startedAt: "",
    comments: { moderation: "first-time" },
    motif: {
      mode: "auto",
      motif: "christmas",
      density: "balanced",
      greeting: "",
      expiresAt: "",
    },
  });
  expect(
    updateSiteSettingsSchema.parse({
      motif: { mode: "manual", density: "subtle", greeting: "  冬日安康  " },
    }).motif,
  ).toEqual({
    mode: "manual",
    density: "subtle",
    greeting: "冬日安康",
  });
  expect(updateSiteSettingsSchema.safeParse({ motif: { expiresAt: "2026-12-31" } }).success).toBe(
    true,
  );
  expect(updateSiteSettingsSchema.safeParse({ motif: { expiresAt: "2026/12/31" } }).success).toBe(
    false,
  );
  expect(updateSiteSettingsSchema.safeParse({ motif: { density: "static" } }).success).toBe(false);
  expect(updateSiteSettingsSchema.safeParse({ motif: { greeting: "a".repeat(81) } }).success).toBe(
    false,
  );
  expect(updateSiteSettingsSchema.parse({ caption: "Keep writing" }).caption).toBe("Keep writing");
  expect(updateSiteSettingsSchema.safeParse({ caption: "x".repeat(301) }).success).toBe(false);
  expect(updateSiteSettingsSchema.parse({ startedAt: "2023-01-20" }).startedAt).toBe("2023-01-20");
  expect(updateSiteSettingsSchema.parse({ startedAt: "" }).startedAt).toBe("");
  expect(updateSiteSettingsSchema.safeParse({ startedAt: "2024-02-30" }).success).toBe(false);
  expect(updateSiteSettingsSchema.safeParse({ startedAt: "2023/01/20" }).success).toBe(false);

  expect(slugSchema.parse("My-First-Post")).toBe("my-first-post");
  expect(slugSchema.parse("42")).toBe("42");
  for (const badSlug of ["中文标题", "-leading-hyphen", "two--hyphens"])
    expect(slugSchema.safeParse(badSlug).success).toBe(false);

  const partialPatch = updateSiteSettingsSchema.parse({ comments: { requireEmail: true } });
  expect(partialPatch.comments).toEqual({ requireEmail: true });

  expect(defaultPenriaConfig.server.clientIpHeader).toBe("x-forwarded-for");
  expect(
    penriaConfigSchema.parse({ server: { clientIpHeader: "cf-connecting-ip" } }).server
      .clientIpHeader,
  ).toBe("cf-connecting-ip");
  expect(penriaConfigSchema.safeParse({ server: { clientIpHeader: "x-spoofed" } }).success).toBe(
    false,
  );
  expect(
    discardDraftSchema.parse({
      expectedStatus: "draft",
      expectedVersion: 1,
      expectedDraftVersion: 2,
    }),
  ).toEqual({ expectedStatus: "draft", expectedVersion: 1, expectedDraftVersion: 2 });
  expect(discardDraftSchema.safeParse({ expectedStatus: "archived" }).success).toBe(false);

  // Read schema tolerates legacy oversized title/description and strips retired keys; update schema enforces strict bounds
  const longDescription = "x".repeat(450);
  const longTitle = "T".repeat(81);
  const readWithRetired = siteSettingsSchema.safeParse({
    description: longDescription,
    title: longTitle,
    captionMode: "fixed",
    captionLines: "legacy",
  });
  expect(readWithRetired.success).toBe(true);
  expect(readWithRetired.data).toMatchObject({ description: longDescription, title: longTitle });
  expect("captionMode" in (readWithRetired.data as Record<string, unknown>)).toBe(false);
  expect(updateSiteSettingsSchema.safeParse({ description: longDescription }).success).toBe(false);
  expect(updateSiteSettingsSchema.safeParse({ title: longTitle }).success).toBe(false);
  expect(updateSiteSettingsSchema.safeParse({ captionMode: "fixed" }).success).toBe(false);

  expect(
    updateSiteSettingsSchema.safeParse({
      head: { favicon: "", meta: { keywords: null }, verification: { google: "" } },
    }).success,
  ).toBe(true);
});

test("validates PostgreSQL config fields and Setup API contracts", () => {
  expect(sslModeSchema.parse("verify-full")).toBe("verify-full");
  expect(sslModeSchema.safeParse("invalid").success).toBe(false);

  const pgConfig = penriaConfigSchema.parse({
    database: {
      driver: "postgres",
      url: "postgresql://penria:secret@db.internal:5432/penria",
      migrationUrl: "postgresql://admin:secret@db.internal:5432/penria",
      sslMode: "require",
    },
  });
  expect(pgConfig.database).toMatchObject({
    driver: "postgres",
    sslMode: "require",
    migrationUrl: "postgresql://admin:secret@db.internal:5432/penria",
  });

  expect(
    postgresConnectionInputSchema.parse({
      driver: "postgres",
      url: "postgresql://user:pass@localhost:5432/penria",
      sslMode: "prefer",
    }),
  ).toMatchObject({ driver: "postgres", sslMode: "prefer" });
  expect(
    postgresConnectionInputSchema.parse({
      driver: "postgres",
      host: "127.0.0.1",
      port: 5432,
      database: "penria",
      user: "penria",
      password: "secret",
    }),
  ).toMatchObject({ driver: "postgres", host: "127.0.0.1", port: 5432 });
  expect(
    postgresConnectionInputSchema.safeParse({
      driver: "postgres",
      url: "mysql://user:pass@localhost:3306/db",
    }).success,
  ).toBe(false);

  expect(setupVerifyTokenSchema.parse({ token: "  abc123  " })).toEqual({ token: "abc123" });
  expect(
    setupTestConnectionSchema.parse({ service: "database", token: "tok", useEnv: true }),
  ).toEqual({ service: "database", token: "tok", useEnv: true });
  expect(
    setupTestConnectionSchema.parse({
      service: "cache",
      token: "tok",
      config: { driver: "redis", url: "rediss://cache.internal:6379/0" },
    }),
  ).toMatchObject({ service: "cache" });
  expect(
    setupTestConnectionSchema.parse({
      service: "search",
      token: "tok",
      config: { driver: "meilisearch", url: "http://meili:7700", apiKey: "master-key" },
    }),
  ).toMatchObject({ service: "search" });
  expect(
    setupStateResponseSchema.parse({
      setupRequired: true,
      tokenHintPath: "/data/.setup-token",
      detectedBaseUrl: "http://localhost:3000",
      lockedByEnv: {
        database: false,
        cache: false,
        search: false,
        baseUrl: false,
        authSecret: true,
      },
      envDrivers: {},
      existingAuthSecretPresent: true,
    }).setupRequired,
  ).toBe(true);
  expect(
    setupCompleteSchema.parse({
      token: "tok",
      infrastructure: {
        database: { driver: "sqlite" },
        cache: { driver: "memory" },
        search: { driver: "minisearch" },
      },
      site: {
        title: "My Blog",
        defaultLocale: "zh-CN",
        baseUrl: "https://blog.example.com",
      },
      admin: {
        name: "Owner",
        email: "Owner@Example.com",
        password: "strong-password-123",
      },
    }).admin?.email,
  ).toBe("owner@example.com");
});

test("validates category tree, tag editing, and custom font contracts", () => {
  expect(
    createCategorySchema.parse({
      name: "随笔",
      parentId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
    }),
  ).toMatchObject({
    name: "随笔",
    parentId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
    description: "",
    sortOrder: 0,
  });
  expect(updateCategorySchema.parse({ parentId: null, name: "Notes" })).toEqual({
    parentId: null,
    name: "Notes",
  });
  expect(updateTagSchema.parse({ name: "TypeScript", slug: "ts" })).toEqual({
    name: "TypeScript",
    slug: "ts",
  });

  // Taxonomy slugs allow Unicode/CJK while post slugs remain ASCII-only
  expect(taxonomySlugSchema.parse("写作工具")).toBe("写作工具");
  expect(taxonomySlugSchema.parse("TypeScript_笔记-2026")).toBe("typescript_笔记-2026");
  expect(createCategorySchema.parse({ name: "写作工具", slug: "写作工具" }).slug).toBe("写作工具");
  expect(createTagSchema.parse({ name: "随笔", slug: "随笔" }).slug).toBe("随笔");
  for (const bad of ["写作--工具", "-写作", "写作/工具"])
    expect(taxonomySlugSchema.safeParse(bad).success).toBe(false);
  expect(slugSchema.safeParse("写作工具").success).toBe(false);

  expect(fontSlotSchema.parse("reading")).toBe("reading");
  expect(fontSlotSchema.parse("ui")).toBe("ui");
  expect(customFontsSettingsSchema.parse({})).toEqual({ reading: null, ui: null });
  expect(
    updateFontWeightsSchema.parse({
      weights: { light: 250, regular: 330, medium: 380, semibold: 520, bold: 630 },
    }),
  ).toMatchObject({ weights: { regular: 330 } });
  expect(updateFontWeightsSchema.parse({ resetToDefaults: true })).toEqual({
    resetToDefaults: true,
  });
  expect(
    publishPostSchema.parse({
      publishedAt: "2027-01-01T00:00:00.000Z",
      requireFuture: true,
    }),
  ).toMatchObject({ requireFuture: true });
});

test("post access defaults, mutations and draft snapshots", () => {
  expect(postVisibilitySchema.parse(undefined)).toBe("public");
  expect(createPostSchema.parse({}).visibility).toBe("public");
  expect(updatePostDraftSchema.parse({})).toEqual({});
  expect(publishPostSchema.parse({})).toEqual({});
  for (const schema of [createPostSchema, updatePostDraftSchema, publishPostSchema]) {
    expect(schema.parse({ accessPassword: " test " }).accessPassword).toBe("test");
    expect(schema.parse({ accessPassword: null }).accessPassword).toBeNull();
    for (const input of [
      { accessPassword: " " },
      { accessPassword: "x".repeat(129) },
      { accessPassword: "secret", visibility: "private" },
    ])
      expect(schema.safeParse(input).success).toBe(false);
  }
  expect(unlockPostSchema.safeParse({ password: "" }).success).toBe(false);
  const snap = {
    title: "test",
    excerpt: "",
    coverMediaId: null,
    categoryId: null,
    tagIds: [],
    contentJson: doc,
    visibility: "unlisted",
  };
  expect(draftSnapshotSchema.safeParse(snap).success).toBe(true);
  expect(draftSnapshotSchema.safeParse({ ...snap, accessPassword: "x" }).success).toBe(false);
});

test("page slugs, moments, and moment patches are validated at the boundary", () => {
  for (const slug of RESERVED_PAGE_SLUGS)
    expect(pageSlugSchema.safeParse(` ${slug.toUpperCase()}`).success).toBe(false);
  expect(
    createPageSchema.parse({ title: "Messages", slug: "Message", contentJson: doc }),
  ).toMatchObject({ slug: "message", status: "draft", allowComments: false });
  expect(createMomentSchema.parse({ contentMd: " a ", tags: [" 睡觉 "] })).toMatchObject({
    contentMd: "a",
    tags: ["睡觉"],
    visibility: "public",
  });
  for (const tags of [[" "], ["x".repeat(33)], Array(13).fill("tag"), [["x"]]])
    expect(createMomentSchema.safeParse({ contentMd: "x", tags }).success).toBe(false);

  const patch = { expectedUpdatedAt: "2026-11-01T10:00:00.003Z", pinned: true };
  expect(updateMomentSchema.parse(patch)).toEqual(patch);
  expect(updateMomentSchema.parse({ contentMd: "edit" })).toEqual({ contentMd: "edit" });
  for (const expectedUpdatedAt of ["today", 123, null])
    expect(updateMomentSchema.safeParse({ expectedUpdatedAt }).success).toBe(false);
});

test("closed setup is minimal and public queries and connection URLs are bounded", () => {
  expect(setupStateResponseSchema.parse({ setupRequired: false })).toEqual({
    setupRequired: false,
  });
  expect(
    setupStateResponseSchema.safeParse({ setupRequired: false, tokenHintPath: "secret" }).success,
  ).toBe(false);
  expect(publicSearchQuerySchema.parse({ q: "  hello ", limit: "50" })).toEqual({
    q: "hello",
    limit: 50,
  });
  for (const query of [{ q: "a".repeat(201) }, { limit: 0 }, { limit: 51 }, { limit: 1.5 }])
    expect(publicSearchQuerySchema.safeParse(query).success).toBe(false);
  for (const url of [
    "https://user@host",
    "http://host?",
    "http://host#",
    "ftp://host",
    "http://@host",
  ])
    expect(meilisearchUrlSchema.safeParse(url).success).toBe(false);
});

test("structured PostgreSQL hosts exclude URL components", () => {
  for (const host of ["postgres", "db.example", "::1", "[::1]"])
    expect(postgresHostSchema.safeParse(host).success).toBe(true);
  for (const host of [
    "db:123",
    "user@db",
    "db/path",
    "db#fragment",
    "[::1]:5555",
    "db?query",
    "db%2fpath",
  ])
    expect(postgresHostSchema.safeParse(host).success).toBe(false);
});
