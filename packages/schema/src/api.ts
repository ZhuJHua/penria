import { z } from "zod";
import { fontWeightMapSchema, meilisearchUrlSchema, sslModeSchema } from "./config";
import { validateTiptapDoc } from "./tiptap";

const contentJson = z.unknown().transform((value, ctx) => {
  const doc = validateTiptapDoc(value);
  if (doc.success) return doc.data;
  ctx.addIssue({ code: "custom", path: doc.error.segments, message: doc.error.message });
  return z.NEVER;
});
const id = z.ulid();
export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const taxonomySlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(120)
  .regex(/^[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*$/u);
const postVisibility = z.enum(["public", "unlisted", "private"]);
export const postVisibilitySchema = postVisibility.default("public");
export type PostVisibility = z.infer<typeof postVisibilitySchema>;
const accessPassword = z.string().trim().min(1).max(128).nullish();
const validProtection = (input: { visibility?: PostVisibility; accessPassword?: string | null }) =>
  input.visibility !== "private" || !input.accessPassword;
const protectionError = {
  path: ["accessPassword"],
  message: "Private posts cannot have a password",
};
export const unlockPostSchema = z.strictObject({ password: z.string().min(1).max(128) });
export type UnlockPostInput = z.infer<typeof unlockPostSchema>;

export const postStatusSchema = z.enum(["draft", "published", "archived", "deleted"]);
export type PostStatus = z.infer<typeof postStatusSchema>;
export const effectivePostStatusSchema = z.enum([
  "draft",
  "published",
  "scheduled",
  "archived",
  "deleted",
]);
export type EffectivePostStatus = z.infer<typeof effectivePostStatusSchema>;
export const commentStatusSchema = z.enum(["pending", "approved", "spam", "deleted"]);
export type CommentStatus = z.infer<typeof commentStatusSchema>;
export const apiKeyScopeSchema = z.enum([
  "posts:read",
  "posts:write",
  "posts:force",
  "media:write",
]);
export type ApiKeyScope = z.infer<typeof apiKeyScopeSchema>;
export const tocItemSchema = z.object({
  id: z.string(),
  level: z.int().min(2).max(4),
  text: z.string(),
});
export type TocItem = z.infer<typeof tocItemSchema>;
export const draftSnapshotSchema = z.strictObject({
  visibility: postVisibility.optional(),
  title: z.string(),
  slug: z.string().optional(),
  excerpt: z.string(),
  coverMediaId: id.nullable(),
  categoryId: id.nullable(),
  tagIds: z.array(id),
  publishedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  allowComments: z.boolean().optional(),
  pinned: z.boolean().optional(),
  contentJson,
});
export type DraftSnapshot = z.infer<typeof draftSnapshotSchema>;
export const mediaCheckRequestSchema = z.strictObject({
  hashes: z
    .array(z.string().regex(/^[0-9a-f]{64}$/i))
    .min(1)
    .max(100),
});
export const upsertBySourcePostSchema = z.strictObject({
  title: z.string().optional(),
  slug: slugSchema.optional(),
  excerpt: z.string().optional(),
  status: postStatusSchema.exclude(["deleted"]).default("draft"),
  publishedAt: z.iso.datetime({ offset: true }).optional(),
  category: z.string().optional(),
  tags: z.array(z.string()).optional(),
  coverMediaId: id.nullish(),
  contentJson,
  mediaMap: z.record(z.string(), id).optional(),
  meta: z.record(z.string(), z.json()).optional(),
  expectedVersion: z.int().nonnegative().optional(),
  force: z.boolean().default(false),
});
export const createPostSchema = z
  .strictObject({
    visibility: postVisibilitySchema,
    accessPassword,
    title: z.string().trim().max(200).default(""),
    slug: z.string().trim().max(120).optional(),
    excerpt: z.string().max(500).default(""),
    coverMediaId: id.nullish(),
    categoryId: id.nullish(),
    tagIds: z.array(id).optional(),
    tags: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
    contentJson: contentJson.optional(),
    status: z.enum(["draft", "published"]).default("draft"),
    publishedAt: z.iso.datetime({ offset: true }).nullish(),
    allowComments: z.boolean().default(true),
    pinned: z.boolean().default(false),
  })
  .refine(validProtection, protectionError);
export type CreatePostInput = Omit<z.infer<typeof createPostSchema>, "visibility"> & {
  visibility?: PostVisibility;
};
export const updatePostDraftSchema = z
  .strictObject({
    visibility: postVisibility.optional(),
    accessPassword,
    title: z.string().max(200).optional(),
    slug: z.string().trim().max(120).optional(),
    excerpt: z.string().max(500).optional(),
    coverMediaId: id.nullish(),
    categoryId: id.nullish(),
    tagIds: z.array(id).optional(),
    tags: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
    contentJson: contentJson.optional(),
    publishedAt: z.iso.datetime({ offset: true }).nullish(),
    allowComments: z.boolean().optional(),
    pinned: z.boolean().optional(),
    expectedDraftVersion: z.int().nonnegative().optional(),
    expectedVersion: z.int().positive().optional(),
  })
  .refine(validProtection, protectionError);
export type UpdatePostDraftInput = z.infer<typeof updatePostDraftSchema>;
export const publishPostSchema = z
  .strictObject({
    visibility: postVisibility.optional(),
    accessPassword,
    title: z.string().trim().min(1).max(200).optional(),
    slug: z.string().trim().max(120).optional(),
    excerpt: z.string().max(500).optional(),
    coverMediaId: id.nullish(),
    categoryId: id.nullish(),
    tagIds: z.array(id).optional(),
    tags: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
    contentJson: contentJson.optional(),
    publishedAt: z.iso.datetime({ offset: true }).nullish(),
    requireFuture: z.boolean().optional(),
    allowComments: z.boolean().optional(),
    pinned: z.boolean().optional(),
    expectedVersion: z.int().positive().optional(),
    expectedDraftVersion: z.int().nonnegative().optional(),
  })
  .refine(validProtection, protectionError);
export type PublishPostInput = z.infer<typeof publishPostSchema>;
export const withdrawPostSchema = z.strictObject({
  expectedVersion: publishPostSchema.shape.expectedVersion,
  expectedDraftVersion: publishPostSchema.shape.expectedDraftVersion,
});
export type WithdrawPostInput = z.infer<typeof withdrawPostSchema>;
export const discardDraftSchema = z.strictObject({
  expectedStatus: z.enum(["draft", "published"]).optional(),
  expectedVersion: z.int().positive().optional(),
  expectedDraftVersion: z.int().nonnegative().optional(),
});
export type DiscardDraftInput = z.infer<typeof discardDraftSchema>;
export const previewPostSchema = z.strictObject({
  title: z.string().max(200).optional(),
  contentJson,
});
export const createCategorySchema = z.strictObject({
  name: z.string().trim().min(1).max(64),
  slug: taxonomySlugSchema.optional(),
  parentId: id.nullish(),
  description: z.string().max(300).default(""),
  sortOrder: z.int().default(0),
});
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export const updateCategorySchema = z.strictObject({
  name: z.string().trim().min(1).max(64).optional(),
  slug: taxonomySlugSchema.optional(),
  parentId: id.nullish(),
  description: z.string().max(300).optional(),
  sortOrder: z.int().optional(),
});
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export const createTagSchema = z.strictObject({
  name: z.string().trim().min(1).max(64),
  slug: taxonomySlugSchema.optional(),
});
export type CreateTagInput = z.infer<typeof createTagSchema>;
export const updateTagSchema = z.strictObject({
  name: z.string().trim().min(1).max(64).optional(),
  slug: taxonomySlugSchema.optional(),
});
export type UpdateTagInput = z.infer<typeof updateTagSchema>;
const expectedBundleId = z.string().min(1).optional();
export const updateFontWeightsSchema = z.union([
  z.strictObject({ resetToDefaults: z.literal(true), expectedBundleId }),
  z.strictObject({ weights: fontWeightMapSchema, expectedBundleId }),
]);
export type UpdateFontWeightsInput = z.infer<typeof updateFontWeightsSchema>;

const optionalEmail = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v === "" ? undefined : v))
  .pipe(z.email().optional());
const optionalHttpUrl = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v === "" ? undefined : v))
  .pipe(z.httpUrl().optional());

export const createCommentSchema = z.strictObject({
  authorName: z.string().trim().min(1).max(100),
  authorEmail: optionalEmail,
  authorUrl: optionalHttpUrl,
  contentMd: z.string().trim().min(1).max(10_000),
  rootId: id.nullish(),
  replyToId: id.nullish(),
  websiteTrap: z.string().max(200).optional(),
  renderToken: z.string().min(1).max(256).optional(),
  turnstileToken: z.string().min(1).max(4096).optional(),
  clientSubmissionId: z.string().trim().min(1).max(64).optional(),
});
export type CreateCommentInput = z.infer<typeof createCommentSchema>;
export const moderateCommentSchema = z.strictObject({
  action: z.enum(["approve", "spam", "restore", "delete"]),
});
export type ModerateCommentInput = z.infer<typeof moderateCommentSchema>;
export const adminReplyCommentSchema = z.strictObject({
  contentMd: z.string().trim().min(1).max(10_000),
});
export type AdminReplyCommentInput = z.infer<typeof adminReplyCommentSchema>;
export const setLikeSchema = z.strictObject({ liked: z.boolean() });
export const createApiKeySchema = z.strictObject({
  name: z.string().trim().min(1).max(32),
  scopes: z.array(apiKeyScopeSchema).min(1).default(["posts:read", "posts:write", "media:write"]),
  expiresInDays: z.int().min(1).max(365).nullable().optional(),
});
export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;
export const changePasswordSchema = z.strictObject({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
  revokeOtherSessions: z.boolean().default(false),
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

const postgresUrlSchema = z
  .string()
  .trim()
  .min(1)
  .refine((v) => /^postgres(?:ql)?:\/\//i.test(v), "Must be a postgresql:// or postgres:// URL");
const redisUrlSchema = z
  .string()
  .trim()
  .min(1)
  .refine((v) => /^rediss?:\/\//i.test(v), "Must be a redis:// or rediss:// URL");

export const sqliteConnectionInputSchema = z.strictObject({
  driver: z.literal("sqlite"),
});
export type SqliteConnectionInput = z.infer<typeof sqliteConnectionInputSchema>;

export const publicSearchQuerySchema = z.object({
  q: z.string().trim().max(200).default(""),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const postgresHostSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine((host) => {
    if (/[/\\?#@%\s]/.test(host)) return false;
    if (!host.includes(":")) return /^[a-zA-Z0-9._-]+$/.test(host);
    return z.ipv6().safeParse(host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host)
      .success;
  });

export const postgresConnectionInputSchema = z.union([
  z.strictObject({
    driver: z.literal("postgres"),
    url: postgresUrlSchema,
    sslMode: sslModeSchema.optional(),
  }),
  z.strictObject({
    driver: z.literal("postgres"),
    host: postgresHostSchema,
    port: z.int().min(1).max(65535).optional(),
    database: z.string().trim().min(1).max(128),
    user: z.string().trim().min(1).max(128),
    password: z.string().max(512),
    sslMode: sslModeSchema.optional(),
  }),
]);
export type PostgresConnectionInput = z.infer<typeof postgresConnectionInputSchema>;

export const redisConnectionInputSchema = z.strictObject({
  driver: z.literal("redis"),
  url: redisUrlSchema,
});
export type RedisConnectionInput = z.infer<typeof redisConnectionInputSchema>;

export const meilisearchConnectionInputSchema = z.strictObject({
  driver: z.literal("meilisearch"),
  url: meilisearchUrlSchema,
  apiKey: z.string().trim().min(1).max(512).optional(),
  indexName: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
});
export type MeilisearchConnectionInput = z.infer<typeof meilisearchConnectionInputSchema>;

export const setupProbeStatusSchema = z.enum([
  "empty",
  "existing_penria_admin",
  "existing_penria_no_users",
  "existing_penria_non_admin_users",
  "foreign_or_incompatible",
  "connected",
  "reachable_missing_index",
  "timeout",
  "auth_failed",
  "unreachable",
  "blocked_host",
  "permission_denied",
  "invalid_config",
]);
export type SetupProbeStatus = z.infer<typeof setupProbeStatusSchema>;

const openSetupStateSchema = z.strictObject({
  setupRequired: z.literal(true),
  tokenHintPath: z.string(),
  detectedBaseUrl: z.string(),
  lockedByEnv: z.strictObject({
    database: z.boolean(),
    cache: z.boolean(),
    search: z.boolean(),
    baseUrl: z.boolean(),
    authSecret: z.boolean(),
  }),
  envDrivers: z.strictObject({
    database: z.enum(["sqlite", "postgres"]).optional(),
    cache: z.enum(["memory", "redis"]).optional(),
    search: z.enum(["minisearch", "meilisearch"]).optional(),
  }),
  existingTwoFactor: z.boolean().optional(),
  existingAuthSecretPresent: z.boolean(),
});
export type OpenSetupState = z.infer<typeof openSetupStateSchema>;
export const setupStateResponseSchema = z.discriminatedUnion("setupRequired", [
  z.strictObject({ setupRequired: z.literal(false) }),
  openSetupStateSchema,
]);
export type SetupStateResponse = z.infer<typeof setupStateResponseSchema>;

export const setupVerifyTokenSchema = z.strictObject({
  token: z.string().trim().min(1).max(256),
});
export type SetupVerifyTokenInput = z.infer<typeof setupVerifyTokenSchema>;

export const setupTestConnectionSchema = z.discriminatedUnion("service", [
  z.strictObject({
    service: z.literal("database"),
    token: z.string().trim().min(1).max(256),
    useEnv: z.boolean().optional(),
    config: z.union([sqliteConnectionInputSchema, postgresConnectionInputSchema]).optional(),
  }),
  z.strictObject({
    service: z.literal("cache"),
    token: z.string().trim().min(1).max(256),
    useEnv: z.boolean().optional(),
    config: redisConnectionInputSchema.optional(),
  }),
  z.strictObject({
    service: z.literal("search"),
    token: z.string().trim().min(1).max(256),
    useEnv: z.boolean().optional(),
    config: meilisearchConnectionInputSchema.optional(),
  }),
]);
export type SetupTestConnectionInput = z.infer<typeof setupTestConnectionSchema>;

export const setupTestConnectionResponseSchema = z.strictObject({
  ok: z.boolean(),
  service: z.enum(["database", "cache", "search"]),
  driver: z.enum(["sqlite", "postgres", "redis", "meilisearch"]),
  status: setupProbeStatusSchema,
  latencyMs: z.number().nonnegative(),
  existingSite: z
    .strictObject({
      title: z.string(),
      postCount: z.int().nonnegative(),
      adminCount: z.int().nonnegative(),
      pendingMigrations: z.int().nonnegative(),
      hasTwoFactor: z.boolean(),
    })
    .optional(),
  detailCode: z.string().optional(),
});
export type SetupTestConnectionResponse = z.infer<typeof setupTestConnectionResponseSchema>;

export const setupCompleteSchema = z.strictObject({
  token: z.string().trim().min(1).max(256),
  infrastructure: z.strictObject({
    database: z.union([
      z.strictObject({ driver: z.literal("sqlite") }),
      postgresConnectionInputSchema,
      z.strictObject({ driver: z.literal("env") }),
    ]),
    cache: z.union([
      z.strictObject({ driver: z.literal("memory") }),
      redisConnectionInputSchema,
      z.strictObject({ driver: z.literal("env") }),
    ]),
    search: z.union([
      z.strictObject({ driver: z.literal("minisearch") }),
      meilisearchConnectionInputSchema,
      z.strictObject({ driver: z.literal("env") }),
    ]),
  }),
  site: z
    .strictObject({
      title: z.string().trim().min(1).max(80),
      description: z.string().max(300).optional(),
      defaultLocale: z.enum(["zh-CN", "en"]),
      baseUrl: z.url({ protocol: /^https?$/ }),
    })
    .optional(),
  baseUrl: z.url({ protocol: /^https?$/ }).optional(),
  admin: z
    .strictObject({
      name: z.string().trim().min(1).max(80),
      email: z.email().toLowerCase(),
      password: z.string().min(8).max(128),
    })
    .optional(),
  authSecret: z.string().trim().min(32).max(256).optional(),
});
export type SetupCompleteInput = z.infer<typeof setupCompleteSchema>;

export const setupCompleteResponseSchema = z.strictObject({
  ok: z.literal(true),
  reusedExisting: z.boolean(),
  siteTitle: z.string(),
  postCount: z.int().nonnegative(),
  adminCount: z.int().nonnegative(),
  nextAdminPath: z.enum(["/admin", "/admin/login"]),
});
export type SetupCompleteResponse = z.infer<typeof setupCompleteResponseSchema>;

export const momentVisibilitySchema = z.enum(["public", "private"]);
export type MomentVisibility = z.infer<typeof momentVisibilitySchema>;
const momentFields = {
  contentMd: z.string().trim().min(1).max(10000),
  tags: z.array(z.string().trim().min(1).max(32)).max(12),
  visibility: momentVisibilitySchema,
  pinned: z.boolean(),
};
export const createMomentSchema = z.strictObject({
  ...momentFields,
  tags: momentFields.tags.default([]),
  visibility: momentVisibilitySchema.default("public"),
  pinned: momentFields.pinned.default(false),
});
export const updateMomentSchema = z
  .strictObject(momentFields)
  .partial()
  .extend({
    expectedUpdatedAt: z.iso.datetime({ offset: true }).optional(),
  });
export const MAX_MOMENT_PAGE = 10_000;
export const momentQuerySchema = z.strictObject({
  tag: z.string().trim().min(1).max(32).optional(),
  page: z.coerce.number().int().positive().max(MAX_MOMENT_PAGE).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type CreateMomentInput = z.input<typeof createMomentSchema>;
export type UpdateMomentInput = z.infer<typeof updateMomentSchema>;
export type MomentQuery = z.infer<typeof momentQuerySchema>;
export type Moment = z.output<typeof createMomentSchema> & {
  id: string;
  contentHtml: string;
  authorId: string;
  createdAt: string;
  updatedAt: string;
};
export type PublicMoment = Omit<Moment, "contentMd" | "authorId">;

export const pageStatusSchema = z.enum(["draft", "published"]);
export type PageStatus = z.infer<typeof pageStatusSchema>;
export const RESERVED_PAGE_SLUGS: ReadonlySet<string> = new Set([
  "posts",
  "categories",
  "tags",
  "archives",
  "about",
  "rss",
  "moments",
  "admin",
  "setup",
  "api",
  "404",
  "search",
  "login",
  "feed",
  "sitemap",
  "robots",
]);
export const pageSlugSchema = slugSchema.refine(
  (slug) => !RESERVED_PAGE_SLUGS.has(slug),
  "Reserved page slug",
);
const pageFields = {
  slug: pageSlugSchema,
  title: z.string().trim().min(1).max(200),
  contentJson,
  status: pageStatusSchema,
  showInNav: z.boolean(),
  navOrder: z.int32(),
  allowComments: z.boolean(),
};
export const createPageSchema = z.strictObject({
  ...pageFields,
  status: pageStatusSchema.default("draft"),
  showInNav: pageFields.showInNav.default(false),
  navOrder: pageFields.navOrder.default(0),
  allowComments: pageFields.allowComments.default(false),
});
export const updatePageSchema = z
  .strictObject(pageFields)
  .partial()
  .extend({ expectedVersion: z.int().positive().optional() });
export type CreatePageInput = z.input<typeof createPageSchema> & {
  contentJson: z.output<typeof contentJson>;
};
export type UpdatePageInput = z.infer<typeof updatePageSchema>;
export type PageDto = z.output<typeof createPageSchema> & {
  id: string;
  contentHtml: string;
  tocJson: TocItem[];
  rendererVersion: string;
  version: number;
  authorId: string;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};
export type PublicPage = Pick<
  PageDto,
  | "id"
  | "slug"
  | "title"
  | "contentHtml"
  | "tocJson"
  | "allowComments"
  | "publishedAt"
  | "updatedAt"
>;
export type CommentTarget = { kind: "post"; id: string } | { kind: "page"; id: string };
export interface CommentTargetDto {
  targetKind: CommentTarget["kind"];
  targetId: string;
  postId: string | null;
  pageId: string | null;
  targetTitle: string;
  targetSlug: string;
}
