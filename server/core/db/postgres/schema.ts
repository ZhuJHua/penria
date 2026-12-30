import { desc, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { monotonicFactory, ulid } from "ulid";
import type { z } from "zod";
import type {
  draftSnapshotSchema,
  MomentVisibility,
  PageStatus,
  PostRevisionReason,
  PostVisibility,
  postStatusSchema,
  TiptapDoc,
  tocItemSchema,
} from "../../../../shared/schema";

const monotonicUlid = monotonicFactory();
const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => ulid());
const monotonicId = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => monotonicUlid());
const time = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const now = (name: string) =>
  time(name)
    .notNull()
    .$defaultFn(() => new Date());
const flag = (name: string) => boolean(name);
const json = <T>(name: string) => jsonb(name).$type<T>();
const timestamps = () => ({ createdAt: now("created_at"), updatedAt: now("updated_at") });

export const users = pgTable("users", {
  id: id(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: flag("email_verified").notNull().default(false),
  image: text("image"),
  role: text("role").notNull().default("user"),
  twoFactorEnabled: flag("two_factor_enabled").notNull().default(false),
  ...timestamps(),
});
const userId = () =>
  text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });
export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    expiresAt: time("expires_at").notNull(),
    token: text("token").notNull().unique(),
    ...timestamps(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: userId(),
  },
  (t) => [index("idx_sessions_user").on(t.userId)],
);
export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: userId(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: time("access_token_expires_at"),
    refreshTokenExpiresAt: time("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    ...timestamps(),
  },
  (t) => [
    index("idx_accounts_user").on(t.userId),
    uniqueIndex("idx_accounts_provider").on(t.providerId, t.accountId),
  ],
);
export const verifications = pgTable(
  "verifications",
  {
    id: id(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: time("expires_at").notNull(),
    ...timestamps(),
  },
  (t) => [index("idx_verifications_identifier").on(t.identifier)],
);
export const twoFactors = pgTable(
  "two_factors",
  {
    id: id(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: userId(),
    verified: flag("verified").notNull().default(true),
    failedVerificationCount: integer("failed_verification_count").notNull().default(0),
    lockedUntil: time("locked_until"),
  },
  (t) => [index("idx_two_factors_user").on(t.userId), index("idx_two_factors_secret").on(t.secret)],
);
export const passkeys = pgTable(
  "passkeys",
  {
    id: id(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: userId(),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull().default(0),
    deviceType: text("device_type").notNull(),
    backedUp: flag("backed_up").notNull().default(false),
    transports: text("transports"),
    createdAt: time("created_at").$defaultFn(() => new Date()),
    aaguid: text("aaguid"),
  },
  (t) => [
    index("idx_passkeys_user").on(t.userId),
    index("idx_passkeys_credential").on(t.credentialID),
  ],
);

export const categories = pgTable(
  "categories",
  {
    id: id(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    parentId: text("parent_id").references((): AnyPgColumn => categories.id, {
      onDelete: "set null",
    }),
    description: text("description").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: now("created_at"),
  },
  (t) => [index("idx_categories_parent").on(t.parentId)],
);
export const tags = pgTable("tags", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  createdAt: now("created_at"),
});
export const media = pgTable("media", {
  id: id(),
  sha256: text("sha256").notNull().unique(),
  status: text("status", { enum: ["pending", "ready", "deleting"] })
    .notNull()
    .default("pending"),
  visibility: text("visibility", { enum: ["private", "public"] })
    .notNull()
    .default("private"),
  storageDriver: text("storage_driver", { enum: ["local"] }).notNull(),
  storageKey: text("storage_key").notNull(),
  originalName: text("original_name").notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  width: integer("width"),
  height: integer("height"),
  uploadedBy: text("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: now("created_at"),
});
export const moments = pgTable(
  "moments",
  {
    id: id(),
    contentMd: text("content_md").notNull(),
    contentHtml: text("content_html").notNull(),
    tags: json<string[]>("tags").notNull().default([]),
    visibility: text("visibility").$type<MomentVisibility>().notNull().default("public"),
    pinned: flag("pinned").notNull().default(false),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    ...timestamps(),
  },
  (t) => [
    check("moments_visibility", sql`${t.visibility} in ('public','private')`),
    index("idx_moments_timeline").on(t.visibility, desc(t.pinned), desc(t.createdAt), desc(t.id)),
  ],
);
export const pages = pgTable(
  "pages",
  {
    id: id(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    contentJson: json<TiptapDoc>("content_json").notNull(),
    contentHtml: text("content_html").notNull(),
    tocJson: json<z.infer<typeof tocItemSchema>[]>("toc_json").notNull().default([]),
    rendererVersion: text("renderer_version").notNull(),
    status: text("status").$type<PageStatus>().notNull().default("draft"),
    showInNav: flag("show_in_nav").notNull().default(false),
    navOrder: integer("nav_order").notNull().default(0),
    allowComments: flag("allow_comments").notNull().default(false),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    version: integer("version").notNull().default(1),
    publishedAt: time("published_at"),
    ...timestamps(),
  },
  (t) => [
    check("pages_status", sql`${t.status} in ('draft','published')`),
    index("idx_pages_nav").on(t.status, t.showInNav, t.navOrder, t.id),
  ],
);
export const posts = pgTable(
  "posts",
  {
    id: id(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    visibility: text("visibility").$type<PostVisibility>().notNull().default("public"),
    passwordHash: text("password_hash"),
    draftPasswordHash: text("draft_password_hash"),
    excerpt: text("excerpt").notNull().default(""),
    coverMediaId: text("cover_media_id").references(() => media.id, { onDelete: "set null" }),
    rendererVersion: text("renderer_version").notNull().default("v1"),
    contentJson: json<TiptapDoc>("content_json").notNull(),
    contentHtml: text("content_html").notNull().default(""),
    contentText: text("content_text").notNull().default(""),
    tocJson: json<z.infer<typeof tocItemSchema>[]>("toc_json").notNull().default([]),
    draftSnapshotJson: json<z.infer<typeof draftSnapshotSchema>>("draft_snapshot_json"),
    draftVersion: integer("draft_version").notNull().default(0),
    draftBaseVersion: integer("draft_base_version"),
    draftUpdatedAt: time("draft_updated_at"),
    wordCount: integer("word_count").notNull().default(0),
    readingTimeMinutes: integer("reading_time_minutes").notNull().default(1),
    status: text("status").$type<z.infer<typeof postStatusSchema>>().notNull().default("draft"),
    pinned: flag("pinned").notNull().default(false),
    allowComments: flag("allow_comments").notNull().default(true),
    categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    version: integer("version").notNull().default(1),
    viewCount: integer("view_count").notNull().default(0),
    likeCount: integer("like_count").notNull().default(0),
    publishedAt: time("published_at"),
    ...timestamps(),
  },
  (t) => [
    check("posts_visibility", sql`${t.visibility} in ('public','unlisted','private')`),
    check("posts_private_password", sql`${t.visibility} <> 'private' or ${t.passwordHash} is null`),
    index("idx_posts_discovery").on(t.status, t.visibility, desc(t.pinned), desc(t.publishedAt)),
    index("idx_posts_status_published").on(t.status, desc(t.pinned), desc(t.publishedAt)),
    index("idx_posts_admin_updated").on(desc(t.updatedAt), desc(t.id)),
    index("idx_posts_category").on(t.categoryId),
  ],
);
const postId = (name = "post_id") =>
  text(name)
    .notNull()
    .references(() => posts.id, { onDelete: "cascade" });
export const outboxEvents = pgTable("outbox_events", {
  id: id(),
  eventType: text("event_type", {
    enum: ["post.synced", "post.unpublished", "post.rerender"],
  }).notNull(),
  postId: postId(),
  postVersion: integer("post_version").notNull(),
  payloadJson: json<unknown>("payload_json"),
  createdAt: now("created_at"),
});
export const idempotencyKeys = pgTable("idempotency_keys", {
  scopeKey: text("scope_key").primaryKey(),
  requestHash: text("request_hash").notNull(),
  statusCode: integer("status_code").notNull(),
  responseJson: json<unknown>("response_json").notNull(),
  expiresAt: time("expires_at").notNull(),
});
export const postTags = pgTable(
  "post_tags",
  {
    postId: postId(),
    tagId: text("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.postId, t.tagId] })],
);
export const postRevisions = pgTable(
  "post_revisions",
  {
    id: monotonicId(),
    postId: postId(),
    reason: text("reason").$type<PostRevisionReason>().notNull(),
    label: text("label"),
    title: text("title").notNull(),
    excerpt: text("excerpt").notNull().default(""),
    contentJson: json<TiptapDoc>("content_json").notNull(),
    coverMediaId: text("cover_media_id"),
    categoryId: text("category_id"),
    tagIds: json<string[]>("tag_ids").notNull().default([]),
    createdAt: now("created_at"),
  },
  (t) => [
    check("post_revisions_reason", sql`${t.reason} in ('publish','auto','manual','pre_restore')`),
    index("idx_post_revisions_timeline").on(t.postId, desc(t.createdAt), desc(t.id)),
    index("idx_post_revisions_auto")
      .on(t.postId, desc(t.createdAt), desc(t.id))
      .where(sql`${t.reason} = 'auto'`),
  ],
);
export const comments = pgTable(
  "comments",
  {
    id: id(),
    postId: text("post_id").references(() => posts.id, { onDelete: "cascade" }),
    pageId: text("page_id").references(() => pages.id, { onDelete: "cascade" }),
    rootId: text("root_id").references((): AnyPgColumn => comments.id, { onDelete: "cascade" }),
    replyToId: text("reply_to_id").references((): AnyPgColumn => comments.id, {
      onDelete: "set null",
    }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    isAuthor: flag("is_author").notNull().default(false),
    authorName: text("author_name").notNull(),
    authorEmail: text("author_email"),
    authorEmailHash: text("author_email_hash"),
    authorUrl: text("author_url"),
    visitorTokenHash: text("visitor_token_hash"),
    ipHash: text("ip_hash"),
    contentMd: text("content_md").notNull(),
    contentHtml: text("content_html").notNull(),
    status: text("status", { enum: ["pending", "approved", "spam", "deleted"] })
      .notNull()
      .default("pending"),
    ...timestamps(),
  },
  (t) => [
    check("comments_one_target", sql`(${t.postId} is null) <> (${t.pageId} is null)`),
    index("idx_comments_page_status").on(t.pageId, t.status, t.rootId, t.createdAt),
    index("idx_comments_post_status").on(t.postId, t.status, t.rootId, t.createdAt),
    index("idx_comments_visitor_trust").on(t.visitorTokenHash, t.status),
  ],
);
export const postLikes = pgTable(
  "post_likes",
  { postId: postId(), visitorHash: text("visitor_hash").notNull(), createdAt: now("created_at") },
  (t) => [primaryKey({ columns: [t.postId, t.visitorHash] })],
);
export const siteSettings = pgTable("site_settings", {
  key: text("key").primaryKey(),
  valueJson: json<z.core.util.JSONType>("value_json").notNull(),
  updatedAt: now("updated_at"),
});
