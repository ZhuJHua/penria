import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  inArray,
  isNull,
  like,
  lte,
  min,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import {
  extractDiaryLinkIds,
  extractReferencedMediaIds,
  plainText,
} from "../../../../shared/editor/schema";
import { type DraftSnapshot, slugSchema, type TiptapDoc } from "../../../../shared/schema";
import { extractMomentMediaIds } from "../../../renderer";
import {
  CommentError,
  MediaConflictError,
  MomentConflictError,
  PostError,
  TaxonomyError,
} from "../../errors";
import { draftProtection, resolveAccess } from "../../services/post-access";
import {
  assertCommentableEntity,
  assertPostVersions,
  autoExcerpt,
  checkWithdrawVersions,
  countWords,
  enrichCategoryTree,
  extractContentMediaIds,
  generateShortId,
  isMediaReferencedByPost,
  mapCommentStatusCounts,
  POST_SLUG_SEQ_KEY,
  resolveDraftSnapshotSlug,
  resolveIdempotentPostCreate,
  resolvePostNeighbors,
  resolvePublishDate,
  slugifyTaxonomy,
  throwPostConcurrencyError,
  validateCategoryParent,
  validateCommentReplyParent,
  validateCommentSubmissionPolicy,
} from "../repositories/helpers";
import type {
  Comment,
  CreateCommentAtomicInput,
  CreateCommentAtomicResult,
  CreatePostAtomicInput,
  CreatePostAtomicResult,
  IdempotencyRecord,
  Media,
  Post,
  PostSearchSummary,
  PublishedPost,
  PublishPostAtomicInput,
  Repositories,
  SaveDraftAtomicInput,
  Settings,
  Tag,
} from "../repositories/types";
import type { PenriaDatabase } from "./client";
import {
  accounts,
  categories,
  comments,
  idempotencyKeys,
  media,
  moments,
  outboxEvents,
  pages,
  postLikes,
  postReferences,
  posts,
  postTags,
  sessions,
  siteSettings,
  tags,
  twoFactors,
  users,
  verifications,
} from "./schema";

type SqliteExecutor = PenriaDatabase | Parameters<Parameters<PenriaDatabase["transaction"]>[0]>[0];

const {
  passwordHash: _passwordHash,
  draftPasswordHash: _draftPasswordHash,
  draftSnapshotJson: _snapshot,
  ...publishedColumns
} = getTableColumns(posts);
const postSummaryColumns = {
  visibility: posts.visibility,
  passwordProtected: sql<boolean>`${posts.passwordHash} is not null`.mapWith(Boolean),
  id: posts.id,
  slug: posts.slug,
  title: posts.title,
  excerpt: sql<string>`case when ${posts.passwordHash} is null then ${posts.excerpt} else '' end`,
  coverMediaId: sql<
    string | null
  >`case when ${posts.passwordHash} is null then ${posts.coverMediaId} else null end`,
  contentVersion: posts.contentVersion,
  rendererVersion: posts.rendererVersion,
  draftVersion: posts.draftVersion,
  draftBaseVersion: posts.draftBaseVersion,
  draftUpdatedAt: posts.draftUpdatedAt,
  wordCount:
    sql<number>`case when ${posts.passwordHash} is null then ${posts.wordCount} else 0 end`.mapWith(
      Number,
    ),
  readingTimeMinutes:
    sql<number>`case when ${posts.passwordHash} is null then ${posts.readingTimeMinutes} else 0 end`.mapWith(
      Number,
    ),
  status: posts.status,
  pinned: posts.pinned,
  allowComments: posts.allowComments,
  categoryId: posts.categoryId,
  authorId: posts.authorId,
  sourceType: posts.sourceType,
  sourceId: posts.sourceId,
  version: posts.version,
  viewCount:
    sql<number>`case when ${posts.passwordHash} is null then ${posts.viewCount} else 0 end`.mapWith(
      Number,
    ),
  likeCount:
    sql<number>`case when ${posts.passwordHash} is null then ${posts.likeCount} else 0 end`.mapWith(
      Number,
    ),
  publishedAt: posts.publishedAt,
  createdAt: posts.createdAt,
  updatedAt: posts.updatedAt,
};

function indexable(now = new Date()) {
  return and(discoverable(now), isNull(posts.passwordHash));
}
function discoverable(now = new Date()) {
  return and(live(now), eq(posts.visibility, "public"));
}
function live(now = new Date()) {
  return and(
    eq(posts.status, "published"),
    or(isNull(posts.publishedAt), lte(posts.publishedAt, now)),
  );
}

// Synchronous SQLite transaction helpers: node:sqlite rejects async callbacks inside db.transaction().

function findPostByIdTx(tx: SqliteExecutor, id: string): Post | undefined {
  return tx.select().from(posts).where(eq(posts.id, id)).get();
}

function findPostBySlugTx(tx: SqliteExecutor, slug: string): Post | undefined {
  return tx.select().from(posts).where(eq(posts.slug, slug)).get();
}

function assertCommentableTx(
  tx: SqliteExecutor,
  target: CreateCommentAtomicInput["target"],
  now: Date,
  isAdmin: boolean,
  canReadPost?: CreateCommentAtomicInput["canReadPost"],
) {
  const entity =
    target.kind === "post"
      ? findPostByIdTx(tx, target.id)
      : tx.select().from(pages).where(eq(pages.id, target.id)).get();
  assertCommentableEntity(entity, now, isAdmin, canReadPost);
}

function listPublishedTx(tx: SqliteExecutor, now: Date): PublishedPost[] {
  return tx
    .select(publishedColumns)
    .from(posts)
    .where(indexable(now))
    .orderBy(desc(posts.pinned), desc(posts.publishedAt), posts.id)
    .all();
}

function findNextScheduledTx(tx: SqliteExecutor, now: Date): Date | null {
  const row = tx
    .select({ next: min(posts.publishedAt) })
    .from(posts)
    .where(and(eq(posts.status, "published"), gt(posts.publishedAt, now)))
    .get();
  return row?.next ?? null;
}

function getAllSettingsTx(tx: SqliteExecutor): Settings {
  return Object.fromEntries(
    tx
      .select()
      .from(siteSettings)
      .all()
      .filter((r) => !r.key.startsWith("__"))
      .map((r) => [r.key, r.valueJson]),
  );
}

function writeSettingsTx(tx: SqliteExecutor, values: Settings): void {
  for (const [key, valueJson] of Object.entries(values)) {
    tx.insert(siteSettings)
      .values({ key, valueJson })
      .onConflictDoUpdate({ target: siteSettings.key, set: { valueJson, updatedAt: new Date() } })
      .run();
  }
}

function nextPostSequenceTx(tx: SqliteExecutor): number {
  const storedRow = tx
    .select({ valueJson: siteSettings.valueJson })
    .from(siteSettings)
    .where(eq(siteSettings.key, POST_SLUG_SEQ_KEY))
    .get();
  const storedSeq =
    typeof storedRow?.valueJson === "number" && Number.isSafeInteger(storedRow.valueJson)
      ? storedRow.valueJson
      : 0;
  // Scan all existing pure-numeric slugs (including soft-deleted rows since slug is UNIQUE)
  const maxRow = tx
    .select({
      maxNumeric: sql<
        number | bigint | null
      >`max(case when ${posts.slug} glob '[0-9]*' and ${posts.slug} not glob '*[^0-9]*' and length(${posts.slug}) <= 15 then cast(${posts.slug} as integer) else 0 end)`,
    })
    .from(posts)
    .get();
  const nextSeq = Math.max(storedSeq, Number(maxRow?.maxNumeric ?? 0)) + 1;
  tx.insert(siteSettings)
    .values({ key: POST_SLUG_SEQ_KEY, valueJson: nextSeq })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { valueJson: nextSeq, updatedAt: new Date() },
    })
    .run();
  return nextSeq;
}

function resolveSlugTx(
  tx: SqliteExecutor,
  explicitSlug: string | undefined,
  excludePostId?: string,
): string {
  const trimmed = explicitSlug?.trim();
  if (trimmed) {
    const parsed = slugSchema.safeParse(trimmed);
    if (!parsed.success) throw new PostError("invalid_slug", 400, "Invalid slug format");
    const existing = findPostBySlugTx(tx, parsed.data);
    if (existing && existing.id !== excludePostId) {
      throw new PostError("slug_conflict", 409, "Slug already in use");
    }
    return parsed.data;
  }
  const strategyRow = tx
    .select({ valueJson: siteSettings.valueJson })
    .from(siteSettings)
    .where(eq(siteSettings.key, "slugStrategy"))
    .get();
  if (strategyRow?.valueJson === "sequence") {
    while (true) {
      const candidate = String(nextPostSequenceTx(tx));
      if (!findPostBySlugTx(tx, candidate)) return candidate;
    }
  }
  while (true) {
    const candidate = generateShortId();
    if (!findPostBySlugTx(tx, candidate)) return candidate;
  }
}

function assertCoverValidTx(
  tx: SqliteExecutor,
  coverMediaId: string | null | undefined,
): string | null {
  if (!coverMediaId) return null;
  const item = tx.select().from(media).where(eq(media.id, coverMediaId)).get();
  if (item?.status !== "ready") {
    throw new PostError("invalid_media", 400, "Cover media does not exist or is not ready");
  }
  return item.id;
}

function assertInlineMediaValidTx(
  tx: SqliteExecutor,
  doc: TiptapDoc | string,
  baseOrigin?: string,
): void {
  const referenced = extractContentMediaIds(doc, baseOrigin);
  if (!referenced.length) return;
  const rows = tx
    .select({ id: media.id, status: media.status })
    .from(media)
    .where(inArray(media.id, referenced))
    .all();
  const readySet = new Set(rows.filter((r) => r.status === "ready").map((r) => r.id));
  const missingMediaIds = referenced.filter((mediaId) => !readySet.has(mediaId));
  if (missingMediaIds.length > 0) {
    throw new PostError("stale_media", 409, "One or more referenced media files no longer exist", {
      missingMediaIds,
    });
  }
}

function assertCategoryValidTx(
  tx: SqliteExecutor,
  categoryId: string | null | undefined,
): string | null {
  if (!categoryId) return null;
  const cat = tx
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.id, categoryId))
    .get();
  if (!cat) throw new PostError("invalid_category", 400, "Category does not exist");
  return cat.id;
}

function findExistingTagIdsTx(tx: SqliteExecutor, ids: readonly string[]): string[] {
  if (!ids.length) return [];
  const unique = [...new Set(ids)];
  return tx
    .select({ id: tags.id })
    .from(tags)
    .where(inArray(tags.id, unique))
    .all()
    .map((row) => row.id);
}

function ensureTagsTx(tx: SqliteExecutor, names: readonly string[]): Tag[] {
  return Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)), (name) => {
    const slug = slugifyTaxonomy(name);
    return (
      tx.insert(tags).values({ name, slug }).onConflictDoNothing().returning().get() ??
      tx.select().from(tags).where(eq(tags.slug, slug)).get()!
    );
  });
}

function resolveAndValidateTagIdsTx(
  tx: SqliteExecutor,
  tagIds: string[] | undefined,
  tagNames: string[] | undefined,
  fallback: string[],
): string[] {
  const explicitIds = tagIds === undefined && tagNames === undefined ? fallback : (tagIds ?? []);
  const uniqueExplicit = [...new Set(explicitIds)];
  if (uniqueExplicit.length > 0) {
    const existing = new Set(findExistingTagIdsTx(tx, uniqueExplicit));
    const missingTagIds = uniqueExplicit.filter((id) => !existing.has(id));
    if (missingTagIds.length > 0) {
      throw new PostError("stale_tags", 409, "One or more selected tags no longer exist", {
        missingTagIds,
      });
    }
  }
  const resolved = new Set<string>(uniqueExplicit);
  if (tagNames?.length) {
    for (const tag of ensureTagsTx(tx, tagNames)) resolved.add(tag.id);
  }
  return [...resolved];
}

function getPostTagIdsTx(tx: SqliteExecutor, postId: string): string[] {
  return tx
    .select({ tagId: postTags.tagId })
    .from(postTags)
    .where(eq(postTags.postId, postId))
    .all()
    .map((r) => r.tagId);
}

function setPostTagsTx(tx: SqliteExecutor, postId: string, tagIds: readonly string[]): void {
  tx.delete(postTags).where(eq(postTags.postId, postId)).run();
  if (tagIds.length) {
    tx.insert(postTags)
      .values([...new Set(tagIds)].map((tagId) => ({ postId, tagId })))
      .run();
  }
}

function syncReferencesTx(tx: SqliteExecutor, postId: string, doc: TiptapDoc): void {
  const targets = extractDiaryLinkIds(doc).map((targetSourceId) => ({
    targetSourceType: "moodiary",
    targetSourceId,
  }));
  tx.delete(postReferences).where(eq(postReferences.sourcePostId, postId)).run();
  if (targets.length) {
    tx.insert(postReferences)
      .values(targets.map((target) => ({ ...target, sourcePostId: postId })))
      .onConflictDoNothing()
      .run();
  }
}

function setPublicMediaIdsTx(tx: SqliteExecutor, publicIds: readonly string[]): void {
  if (!publicIds.length) {
    tx.update(media).set({ visibility: "private" }).where(eq(media.visibility, "public")).run();
    return;
  }
  tx.update(media)
    .set({ visibility: "public" })
    .where(and(inArray(media.id, [...publicIds]), eq(media.visibility, "private")))
    .run();
  tx.update(media)
    .set({ visibility: "private" })
    .where(and(notInArray(media.id, [...publicIds]), eq(media.visibility, "public")))
    .run();
}

function collectOtherMediaTx(tx: SqliteExecutor, publicOnly: boolean, baseOrigin?: string) {
  const ids = new Set<string>();
  const pageRows = tx
    .select({ doc: pages.contentJson })
    .from(pages)
    .where(publicOnly ? eq(pages.status, "published") : undefined)
    .all();
  for (const row of pageRows)
    for (const id of extractReferencedMediaIds(row.doc, baseOrigin)) ids.add(id);
  const notes = tx
    .select({ md: moments.contentMd })
    .from(moments)
    .where(publicOnly ? eq(moments.visibility, "public") : undefined)
    .all();
  for (const row of notes) for (const id of extractMomentMediaIds(row.md, baseOrigin)) ids.add(id);
  return ids;
}
function enqueueSearchTx(tx: SqliteExecutor, id: string) {
  const post = findPostByIdTx(tx, id)!;
  tx.insert(outboxEvents)
    .values({ eventType: "post.synced", postId: id, postVersion: post.version, payloadJson: {} })
    .run();
}
function reconcileMediaVisibilityTx(tx: SqliteExecutor, now: Date, baseOrigin?: string): void {
  const publicMediaIds = collectOtherMediaTx(tx, true, baseOrigin);
  for (const post of tx
    .select({ coverMediaId: posts.coverMediaId, contentJson: posts.contentJson })
    .from(posts)
    .where(and(live(now), ne(posts.visibility, "private"), isNull(posts.passwordHash)))
    .all()) {
    if (post.coverMediaId) publicMediaIds.add(post.coverMediaId);
    for (const id of extractReferencedMediaIds(post.contentJson, baseOrigin)) {
      publicMediaIds.add(id);
    }
  }
  setPublicMediaIdsTx(tx, [...publicMediaIds]);
}

function getIdempotencyTx(
  tx: SqliteExecutor,
  scopeKey: string,
  now: Date,
): IdempotencyRecord | undefined {
  return tx
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.scopeKey, scopeKey), gt(idempotencyKeys.expiresAt, now)))
    .get();
}

function setIdempotencyTx(tx: SqliteExecutor, record: IdempotencyRecord): void {
  tx.insert(idempotencyKeys)
    .values(record)
    .onConflictDoUpdate({
      target: idempotencyKeys.scopeKey,
      set: {
        requestHash: record.requestHash,
        statusCode: record.statusCode,
        responseJson: record.responseJson,
        expiresAt: record.expiresAt,
      },
    })
    .run();
}

function lookupIdempotentCreateTx(
  tx: SqliteExecutor,
  idempotency: { scopeKey: string; requestHash: string },
  now: Date,
): CreatePostAtomicResult | null {
  const existingKey = getIdempotencyTx(tx, idempotency.scopeKey, now);
  if (!existingKey) return null;
  const postId = (existingKey.responseJson as { postId?: string } | null)?.postId;
  const existingPost = postId ? findPostByIdTx(tx, postId) : undefined;
  return resolveIdempotentPostCreate(existingKey, existingPost, idempotency.requestHash);
}

function setPinnedWithVersionTx(
  tx: SqliteExecutor,
  id: string,
  version: number,
  pinned: boolean,
  expectedDraftVersion?: number,
): boolean {
  const conditions = [eq(posts.id, id), eq(posts.version, version)];
  if (expectedDraftVersion !== undefined) {
    conditions.push(eq(posts.draftVersion, expectedDraftVersion));
  }
  const whereClause = and(...conditions);
  const current = tx
    .select({
      draftSnapshotJson: posts.draftSnapshotJson,
      draftBaseVersion: posts.draftBaseVersion,
    })
    .from(posts)
    .where(whereClause)
    .get();
  if (!current) return false;
  const nextSnapshot = current.draftSnapshotJson ? { ...current.draftSnapshotJson, pinned } : null;
  const nextBaseVersion =
    current.draftBaseVersion === version ? version + 1 : current.draftBaseVersion;
  return (
    tx
      .update(posts)
      .set({
        pinned,
        draftSnapshotJson: nextSnapshot,
        draftBaseVersion: nextBaseVersion,
        draftVersion: sql`${posts.draftVersion} + 1`,
        updatedAt: new Date(),
        version: version + 1,
      })
      .where(whereClause)
      .run().changes === 1
  );
}

export function createSqliteRepositories(db: PenriaDatabase): Repositories {
  function runTx<T>(fn: (tx: SqliteExecutor) => T, mode: "deferred" | "immediate" = "deferred"): T {
    let result!: T;
    db.transaction(
      (tx) => {
        result = fn(tx);
      },
      { behavior: mode },
    );
    return result;
  }

  const findBySha256Sync = (hash: string) =>
    db.select().from(media).where(eq(media.sha256, hash)).get();
  const setupRequiredSync = () => !db.select({ id: users.id }).from(users).limit(1).get();

  return {
    moments: {
      list: async ({
        tag,
        page = 1,
        pageSize = 20,
        lookahead = false,
        includePrivate = false,
      } = {}) =>
        db
          .select()
          .from(moments)
          .where(
            and(
              includePrivate ? undefined : eq(moments.visibility, "public"),
              tag
                ? sql`exists (select 1 from json_each(${moments.tags}) where value=${tag})`
                : undefined,
            ),
          )
          .orderBy(desc(moments.pinned), desc(moments.createdAt), desc(moments.id))
          .limit(pageSize + (lookahead ? 1 : 0))
          .offset((page - 1) * pageSize)
          .all(),
      hasPublicMoments: async () =>
        Boolean(
          (
            await db
              .select({ id: moments.id })
              .from(moments)
              .where(eq(moments.visibility, "public"))
              .limit(1)
          )[0],
        ),
      getLatestPublicAt: async () => {
        const row = db
          .select({ latestAt: sql<number | bigint | null>`max(${moments.createdAt})` })
          .from(moments)
          .where(eq(moments.visibility, "public"))
          .get();
        return row?.latestAt != null ? new Date(Number(row.latestAt)) : null;
      },
      listDistinctPublicTags: async () =>
        db
          .all<{ tag: string }>(
            sql`select distinct j.value as tag from moments m,json_each(m.tags) j where m.visibility='public' order by tag`,
          )
          .map((row) => row.tag),
      getById: async (id) =>
        (await db.select().from(moments).where(eq(moments.id, id)).limit(1))[0],
      create: async (input, baseOrigin) =>
        runTx((tx) => {
          assertInlineMediaValidTx(tx, input.contentMd, baseOrigin);
          const [row] = tx.insert(moments).values(input).returning().all();
          if (row) reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
          return row!;
        }, "immediate"),
      update: async (id, { expectedUpdatedAt, ...patch }, baseOrigin) =>
        runTx((tx) => {
          if (patch.contentMd) assertInlineMediaValidTx(tx, patch.contentMd, baseOrigin);
          const [row] = tx
            .update(moments)
            .set({ ...patch, updatedAt: sql`max(${moments.updatedAt} + 1, ${Date.now()})` })
            .where(
              and(
                eq(moments.id, id),
                expectedUpdatedAt && eq(moments.updatedAt, expectedUpdatedAt),
              ),
            )
            .returning()
            .all();
          if (
            !row &&
            expectedUpdatedAt &&
            tx.select({ id: moments.id }).from(moments).where(eq(moments.id, id)).get()
          )
            throw new MomentConflictError();
          if (row) reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
          return row;
        }, "immediate"),
      delete: async (id, baseOrigin) =>
        runTx((tx) => {
          const [row] = tx
            .delete(moments)
            .where(eq(moments.id, id))
            .returning({ id: moments.id })
            .all();
          if (row) reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
          return Boolean(row);
        }, "immediate"),
    },
    pages: {
      list: async ({ publishedOnly = false } = {}) =>
        db
          .select()
          .from(pages)
          .where(publishedOnly ? eq(pages.status, "published") : undefined)
          .orderBy(desc(pages.updatedAt), pages.id),
      getBySlug: async (slug) =>
        (await db.select().from(pages).where(eq(pages.slug, slug)).limit(1))[0],
      listNavPages: async () =>
        db
          .select({ id: pages.id, slug: pages.slug, title: pages.title, navOrder: pages.navOrder })
          .from(pages)
          .where(and(eq(pages.status, "published"), eq(pages.showInNav, true)))
          .orderBy(pages.navOrder, pages.id),
      listOutdated: async (rendererVersion, limit, after) =>
        db
          .select()
          .from(pages)
          .where(
            and(
              eq(pages.status, "published"),
              ne(pages.rendererVersion, rendererVersion),
              after ? gt(pages.id, after) : undefined,
            ),
          )
          .orderBy(pages.id)
          .limit(limit),
      storeRender: async (id, version, rendered) =>
        (
          await db
            .update(pages)
            .set({
              contentHtml: rendered.html,
              tocJson: rendered.toc,
              rendererVersion: rendered.rendererVersion,
            })
            .where(and(eq(pages.id, id), eq(pages.version, version), eq(pages.status, "published")))
            .returning({ id: pages.id })
        ).length === 1,
      getById: async (id) => (await db.select().from(pages).where(eq(pages.id, id)).limit(1))[0],
      create: async (input, baseOrigin) =>
        runTx((tx) => {
          if (
            input.slug &&
            tx.select({ id: pages.id }).from(pages).where(eq(pages.slug, input.slug)).limit(1).all()
              .length
          )
            throw new PostError("slug_conflict", 409, "Page slug already in use");
          assertInlineMediaValidTx(tx, input.contentJson, baseOrigin);
          const [row] = tx.insert(pages).values(input).returning().all();
          if (row) reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
          return row!;
        }, "immediate"),
      update: async (id, patch, expectedVersion, baseOrigin) =>
        runTx((tx) => {
          if (
            patch.slug &&
            tx
              .select({ id: pages.id })
              .from(pages)
              .where(and(eq(pages.slug, patch.slug), ne(pages.id, id)))
              .limit(1)
              .all().length
          )
            throw new PostError("slug_conflict", 409, "Page slug already in use");
          if (patch.contentJson) assertInlineMediaValidTx(tx, patch.contentJson, baseOrigin);
          const [row] = tx
            .update(pages)
            .set({ ...patch, updatedAt: new Date(), version: expectedVersion + 1 })
            .where(and(eq(pages.id, id), eq(pages.version, expectedVersion)))
            .returning()
            .all();
          if (row) reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
          return row;
        }, "immediate"),
      delete: async (id, baseOrigin) =>
        runTx((tx) => {
          const [row] = tx.delete(pages).where(eq(pages.id, id)).returning({ id: pages.id }).all();
          if (row) reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
          return Boolean(row);
        }, "immediate"),
    },
    posts: {
      pendingSearch: async (limit, postId) =>
        db
          .select({ id: outboxEvents.id, postId: outboxEvents.postId })
          .from(outboxEvents)
          .where(
            and(
              eq(outboxEvents.eventType, "post.synced"),
              postId ? eq(outboxEvents.postId, postId) : undefined,
            ),
          )
          .orderBy(outboxEvents.id)
          .limit(limit),
      finishSearch: async (ids) => {
        await db.delete(outboxEvents).where(inArray(outboxEvents.id, ids));
      },
      findReferencingMedia: async (id, baseOrigin) =>
        (
          await db
            .select({
              id: posts.id,
              visibility: posts.visibility,
              status: posts.status,
              publishedAt: posts.publishedAt,
              passwordHash: posts.passwordHash,
              coverMediaId: posts.coverMediaId,
              contentJson: posts.contentJson,
            })
            .from(posts)
            .where(live())
        ).filter(
          (row) =>
            row.coverMediaId === id ||
            extractReferencedMediaIds(row.contentJson, baseOrigin).has(id),
        ),
      listOutdated: async (rendererVersion, limit, after) =>
        db
          .select()
          .from(posts)
          .where(
            and(
              eq(posts.status, "published"),
              ne(posts.rendererVersion, rendererVersion),
              after ? gt(posts.id, after) : undefined,
            ),
          )
          .orderBy(posts.id)
          .limit(limit),
      storeRender: async (id, version, rendered) =>
        (
          await db
            .update(posts)
            .set({
              contentHtml: rendered.html,
              tocJson: rendered.toc,
              rendererVersion: rendered.rendererVersion,
            })
            .where(and(eq(posts.id, id), eq(posts.version, version), eq(posts.status, "published")))
            .returning({ id: posts.id })
        ).length === 1,

      findById: async (id) => findPostByIdTx(db, id),
      findBySlug: async (slug) => findPostBySlugTx(db, slug),
      findPublishedBySlug: async (slug, now = new Date()) =>
        db
          .select()
          .from(posts)
          .where(and(eq(posts.slug, slug), live(now)))
          .get(),
      findBySource: async (type, id) =>
        db
          .select()
          .from(posts)
          .where(and(eq(posts.sourceType, type), eq(posts.sourceId, id)))
          .get(),
      findPublishedSlugsBySource: async (sourceType, sourceIds, now = new Date()) => {
        const result = new Map<string, string>();
        if (!sourceIds.length) return result;
        const rows = db
          .select({ sourceId: posts.sourceId, slug: posts.slug })
          .from(posts)
          .where(
            and(
              eq(posts.sourceType, sourceType),
              inArray(posts.sourceId, [...new Set(sourceIds)]),
              discoverable(now),
            ),
          )
          .all();
        for (const row of rows) {
          if (row.sourceId) result.set(row.sourceId, row.slug);
        }
        return result;
      },
      count: async () =>
        db.select({ total: count() }).from(posts).where(ne(posts.status, "deleted")).get()!.total,
      getPublishedStats: async (now = new Date()) => {
        const row = db
          .select({
            totalPosts: count(),
            latestPublishedAt: sql<
              number | bigint | null
            >`max(coalesce(${posts.publishedAt}, ${posts.createdAt}))`,
          })
          .from(posts)
          .where(discoverable(now))
          .get();
        return {
          totalPosts: Number(row?.totalPosts ?? 0),
          latestPublishedAt:
            row?.latestPublishedAt != null ? new Date(Number(row.latestPublishedAt)) : null,
        };
      },
      listPublished: async (now = new Date()) => listPublishedTx(db, now),
      listPublishedSummaries: async ({
        now = new Date(),
        limit,
        offset,
        orderBy = "editorial",
        includeLocked = false,
      } = {}) => {
        const base = db
          .select(postSummaryColumns)
          .from(posts)
          .where(includeLocked ? discoverable(now) : indexable(now))
          .orderBy(
            ...(orderBy === "chronological"
              ? [desc(sql`coalesce(${posts.publishedAt}, ${posts.createdAt})`), desc(posts.id)]
              : [desc(posts.pinned), desc(posts.publishedAt), posts.id]),
          );
        if (limit !== undefined && offset !== undefined) {
          return base.limit(limit).offset(offset).all();
        }
        if (limit !== undefined) return base.limit(limit).all();
        if (offset !== undefined) return base.offset(offset).all();
        return base.all();
      },
      findPublishedSummariesByIds: async (ids, now = new Date()) => {
        if (!ids.length) return [];
        const unique = [...new Set(ids)];
        const rows = db
          .select({ ...postSummaryColumns, contentText: posts.contentText })
          .from(posts)
          .where(and(indexable(now), inArray(posts.id, unique)))
          .all();
        const byId = new Map<string, PostSearchSummary>(rows.map((row) => [row.id, row]));
        return ids
          .map((id) => byId.get(id))
          .filter((row): row is PostSearchSummary => row !== undefined);
      },
      listPublishedSummariesByCategoryIds: async (categoryIds, now = new Date()) => {
        if (!categoryIds.length) return [];
        return db
          .select(postSummaryColumns)
          .from(posts)
          .where(and(discoverable(now), inArray(posts.categoryId, [...new Set(categoryIds)])))
          .orderBy(desc(posts.pinned), desc(posts.publishedAt), posts.id)
          .all();
      },
      listPublishedSummariesByTag: async (tagId, now = new Date()) =>
        db
          .select(postSummaryColumns)
          .from(postTags)
          .innerJoin(posts, eq(posts.id, postTags.postId))
          .where(and(eq(postTags.tagId, tagId), discoverable(now)))
          .orderBy(desc(posts.pinned), desc(posts.publishedAt), posts.id)
          .all(),
      listAdmin: async ({ status = "all", now = new Date() } = {}) => {
        const condition =
          status === "published"
            ? live(now)
            : status === "scheduled"
              ? and(eq(posts.status, "published"), gt(posts.publishedAt, now))
              : status === "draft"
                ? eq(posts.status, "draft")
                : status === "archived"
                  ? eq(posts.status, "archived")
                  : ne(posts.status, "deleted");
        return db
          .select()
          .from(posts)
          .where(condition)
          .orderBy(desc(posts.updatedAt), desc(posts.id))
          .all();
      },
      listAllActive: async () =>
        db
          .select()
          .from(posts)
          .where(ne(posts.status, "deleted"))
          .orderBy(desc(posts.updatedAt), desc(posts.id))
          .all(),
      findNextScheduledAt: async (now = new Date()) => findNextScheduledTx(db, now),
      findNeighbors: async (postId, now = new Date()) => {
        const chronological = db
          .select({ id: posts.id, slug: posts.slug, title: posts.title })
          .from(posts)
          .where(discoverable(now))
          .orderBy(desc(posts.publishedAt), desc(posts.id))
          .all();
        return resolvePostNeighbors(chronological, postId);
      },
      listSearchDocuments: async (now = new Date()) =>
        db
          .select({
            id: posts.id,
            title: posts.title,
            excerpt: posts.excerpt,
            contentText: posts.contentText,
          })
          .from(posts)
          .where(indexable(now))
          .all(),
      create: async (post) => db.insert(posts).values(post).returning().get(),
      updateWithVersion: async (id, version, patch) =>
        db
          .update(posts)
          .set({ ...patch, updatedAt: new Date(), version: sql`${posts.version} + 1` })
          .where(and(eq(posts.id, id), eq(posts.version, version)))
          .run().changes === 1,
      saveDraft: async (id, snapshot, baseVersion, expectedDraftVersion, expectedVersion) => {
        const conditions = [eq(posts.id, id)];
        if (expectedDraftVersion !== undefined) {
          conditions.push(eq(posts.draftVersion, expectedDraftVersion));
        }
        if (expectedVersion !== undefined) {
          conditions.push(eq(posts.version, expectedVersion));
        }
        return (
          db
            .update(posts)
            .set({
              draftSnapshotJson: snapshot,
              draftPasswordHash: sql`case when ${posts.draftSnapshotJson} is null then ${posts.passwordHash} else ${posts.draftPasswordHash} end`,
              draftBaseVersion: baseVersion,
              draftVersion: sql`${posts.draftVersion} + 1`,
              draftUpdatedAt: new Date(),
            })
            .where(and(...conditions))
            .run().changes === 1
        );
      },
      incrementViewsBatch: async (deltas) => {
        if (!deltas.size) return;
        runTx((tx) => {
          for (const [postId, delta] of deltas) {
            if (delta <= 0) continue;
            tx.update(posts)
              .set({ viewCount: sql`${posts.viewCount} + ${delta}` })
              .where(eq(posts.id, postId))
              .run();
          }
        }, "immediate");
      },
      setLike: async (postId, visitorHash, liked, canRead) =>
        runTx((tx) => {
          const post = findPostByIdTx(tx, postId);
          if (!post || !(canRead?.(post) ?? resolveAccess(post).kind === "readable")) return null;
          if (liked) {
            tx.insert(postLikes).values({ postId, visitorHash }).onConflictDoNothing().run();
          } else {
            tx.delete(postLikes)
              .where(and(eq(postLikes.postId, postId), eq(postLikes.visitorHash, visitorHash)))
              .run();
          }
          const total = tx
            .select({ total: count() })
            .from(postLikes)
            .where(eq(postLikes.postId, postId))
            .get()!.total;
          tx.update(posts).set({ likeCount: total }).where(eq(posts.id, postId)).run();
          return { liked, likeCount: total };
        }, "immediate"),
      hasLiked: async (postId, visitorHash) =>
        Boolean(
          db
            .select({ postId: postLikes.postId })
            .from(postLikes)
            .where(and(eq(postLikes.postId, postId), eq(postLikes.visitorHash, visitorHash)))
            .get(),
        ),
      replaceReferences: async (id, targets) => {
        runTx((tx) => {
          tx.delete(postReferences).where(eq(postReferences.sourcePostId, id)).run();
          if (targets.length) {
            tx.insert(postReferences)
              .values(targets.map((target) => ({ ...target, sourcePostId: id })))
              .onConflictDoNothing()
              .run();
          }
        });
      },
      listReferencingPosts: async (sourceType, sourceId) =>
        db
          .select(publishedColumns)
          .from(postReferences)
          .innerJoin(posts, eq(posts.id, postReferences.sourcePostId))
          .where(
            and(
              eq(postReferences.targetSourceType, sourceType),
              eq(postReferences.targetSourceId, sourceId),
              indexable(),
            ),
          )
          .all(),
      createAtomic: async (params: CreatePostAtomicInput): Promise<CreatePostAtomicResult> =>
        runTx((tx) => {
          const now = params.now ?? new Date();
          if (params.idempotency) {
            const existing = lookupIdempotentCreateTx(tx, params.idempotency, now);
            if (existing) return existing;
          }
          const slug = resolveSlugTx(tx, params.input.slug);
          const coverMediaId = assertCoverValidTx(tx, params.input.coverMediaId);
          assertInlineMediaValidTx(tx, params.contentJson, params.baseOrigin);
          const categoryId = assertCategoryValidTx(tx, params.input.categoryId);
          const tagIds = resolveAndValidateTagIdsTx(tx, params.input.tagIds, params.input.tags, []);

          if (params.input.status === "published" && params.rendered) {
            const publishedAt = params.input.publishedAt ? new Date(params.input.publishedAt) : now;
            const excerpt = params.input.excerpt.trim() || autoExcerpt(params.rendered.text);
            const post = tx
              .insert(posts)
              .values({
                authorId: params.authorId,
                visibility: params.input.visibility,
                passwordHash: params.passwordHash,
                slug,
                title: params.title,
                excerpt,
                coverMediaId,
                categoryId,
                contentJson: params.contentJson,
                contentHtml: params.rendered.html,
                contentText: params.rendered.text,
                tocJson: params.rendered.toc,
                rendererVersion: params.rendered.rendererVersion,
                wordCount: params.rendered.wordCount,
                readingTimeMinutes: params.rendered.readingTimeMinutes,
                status: "published",
                pinned: params.input.pinned,
                allowComments: params.input.allowComments,
                publishedAt,
              })
              .returning()
              .get();
            setPostTagsTx(tx, post.id, tagIds);
            syncReferencesTx(tx, post.id, params.contentJson);
            enqueueSearchTx(tx, post.id);
            reconcileMediaVisibilityTx(tx, now, params.baseOrigin);
            if (params.idempotency) {
              setIdempotencyTx(tx, {
                scopeKey: params.idempotency.scopeKey,
                requestHash: params.idempotency.requestHash,
                statusCode: 201,
                responseJson: {
                  postId: post.id,
                  initialVersion: post.version,
                  initialDraftVersion: post.draftVersion,
                },
                expiresAt: new Date(now.getTime() + 86_400_000),
              });
            }
            return {
              kind: "created",
              post: findPostByIdTx(tx, post.id)!,
              initialVersion: post.version,
              initialDraftVersion: post.draftVersion,
              nextScheduledAt: findNextScheduledTx(tx, now),
            };
          }

          const stats = params.draftStats ?? countWords(plainText(params.contentJson));
          const post = tx
            .insert(posts)
            .values({
              authorId: params.authorId,
              visibility: params.input.visibility,
              passwordHash: params.passwordHash,
              slug,
              title: params.title,
              excerpt: params.input.excerpt,
              coverMediaId,
              categoryId,
              contentJson: params.contentJson,
              wordCount: stats.wordCount,
              readingTimeMinutes: stats.readingTimeMinutes,
              status: "draft",
              pinned: params.input.pinned,
              allowComments: params.input.allowComments,
              publishedAt: params.input.publishedAt ? new Date(params.input.publishedAt) : null,
              draftVersion: 1,
              draftUpdatedAt: now,
            })
            .returning()
            .get();
          setPostTagsTx(tx, post.id, tagIds);
          if (params.idempotency) {
            setIdempotencyTx(tx, {
              scopeKey: params.idempotency.scopeKey,
              requestHash: params.idempotency.requestHash,
              statusCode: 201,
              responseJson: {
                postId: post.id,
                initialVersion: post.version,
                initialDraftVersion: post.draftVersion,
              },
              expiresAt: new Date(now.getTime() + 86_400_000),
            });
          }
          return {
            kind: "created",
            post: findPostByIdTx(tx, post.id)!,
            initialVersion: post.version,
            initialDraftVersion: post.draftVersion,
          };
        }, "immediate"),
      saveDraftAtomic: async ({
        id,
        input,
        baseOrigin,
        passwordHash,
      }: SaveDraftAtomicInput): Promise<Post> =>
        runTx((tx) => {
          const post = findPostByIdTx(tx, id);
          if (!post || post.status === "deleted") {
            throw new PostError("not_found", 404, "Post not found");
          }

          const protection = draftProtection(post, input.visibility, passwordHash);
          const keys = Object.keys(input).filter(
            (k) => k !== "expectedVersion" && k !== "expectedDraftVersion",
          );
          if (
            post.status === "published" &&
            passwordHash === undefined &&
            keys.length === 1 &&
            keys[0] === "pinned"
          ) {
            const expectedVersion = input.expectedVersion ?? post.version;
            assertPostVersions(post, {
              expectedVersion,
              expectedDraftVersion: input.expectedDraftVersion,
            });
            const updated = setPinnedWithVersionTx(
              tx,
              post.id,
              expectedVersion,
              input.pinned!,
              input.expectedDraftVersion,
            );
            if (!updated) {
              const latest = findPostByIdTx(tx, id);
              throwPostConcurrencyError(
                latest,
                latest !== undefined && latest.version !== expectedVersion,
              );
            }
            return findPostByIdTx(tx, id)!;
          }

          assertPostVersions(post, { expectedVersion: input.expectedVersion });

          const existingLiveTagIds = getPostTagIdsTx(tx, post.id);

          if (post.status === "published") {
            const prev = post.draftSnapshotJson;
            const nextCoverId =
              input.coverMediaId !== undefined
                ? assertCoverValidTx(tx, input.coverMediaId)
                : prev
                  ? prev.coverMediaId
                  : post.coverMediaId;
            const nextCategoryId =
              input.categoryId !== undefined
                ? assertCategoryValidTx(tx, input.categoryId)
                : prev
                  ? prev.categoryId
                  : post.categoryId;
            const nextDoc = input.contentJson ?? prev?.contentJson ?? post.contentJson;
            assertInlineMediaValidTx(tx, nextDoc, baseOrigin);
            const nextTagIds = resolveAndValidateTagIdsTx(
              tx,
              input.tagIds,
              input.tags,
              prev ? prev.tagIds : existingLiveTagIds,
            );
            const nextPublishedAt =
              input.publishedAt !== undefined
                ? input.publishedAt
                : prev && prev.publishedAt !== undefined
                  ? prev.publishedAt
                  : (post.publishedAt?.toISOString() ?? null);

            const nextSnapshotSlug = resolveDraftSnapshotSlug(input.slug, prev?.slug, post.slug);

            const snapshot: DraftSnapshot = {
              title: input.title ?? prev?.title ?? post.title,
              slug: nextSnapshotSlug,
              excerpt: input.excerpt ?? prev?.excerpt ?? post.excerpt,
              coverMediaId: nextCoverId,
              categoryId: nextCategoryId,
              tagIds: nextTagIds,
              publishedAt: nextPublishedAt,
              visibility: protection.visibility,
              allowComments: input.allowComments ?? prev?.allowComments ?? post.allowComments,
              pinned: input.pinned ?? prev?.pinned ?? post.pinned,
              contentJson: nextDoc,
            };

            const conditions = [eq(posts.id, post.id)];
            if (input.expectedDraftVersion !== undefined) {
              conditions.push(eq(posts.draftVersion, input.expectedDraftVersion));
            }
            if (input.expectedVersion !== undefined) {
              conditions.push(eq(posts.version, input.expectedVersion));
            }
            const saved =
              tx
                .update(posts)
                .set({
                  draftSnapshotJson: snapshot,
                  draftPasswordHash: protection.passwordHash,
                  draftBaseVersion: post.draftBaseVersion ?? post.version,
                  draftVersion: sql`${posts.draftVersion} + 1`,
                  draftUpdatedAt: new Date(),
                })
                .where(and(...conditions))
                .run().changes === 1;
            if (!saved) {
              const latest = findPostByIdTx(tx, id);
              throwPostConcurrencyError(
                latest,
                input.expectedVersion !== undefined &&
                  latest !== undefined &&
                  latest.version !== input.expectedVersion,
              );
            }
            return findPostByIdTx(tx, id)!;
          }

          const nextTitle = input.title ?? post.title;
          const trimmedDraftSlug = input.slug?.trim();
          const nextSlug =
            trimmedDraftSlug && trimmedDraftSlug.toLowerCase() !== post.slug
              ? resolveSlugTx(tx, trimmedDraftSlug, post.id)
              : post.slug;
          const nextCoverId =
            input.coverMediaId !== undefined
              ? assertCoverValidTx(tx, input.coverMediaId)
              : post.coverMediaId;
          const nextCategoryId =
            input.categoryId !== undefined
              ? assertCategoryValidTx(tx, input.categoryId)
              : post.categoryId;
          const nextDoc = input.contentJson ?? post.contentJson;
          assertInlineMediaValidTx(tx, nextDoc, baseOrigin);
          const stats = countWords(plainText(nextDoc));
          const nextTagIds = resolveAndValidateTagIdsTx(
            tx,
            input.tagIds,
            input.tags,
            existingLiveTagIds,
          );

          const now = new Date();
          const conditions = [eq(posts.id, post.id)];
          if (input.expectedDraftVersion !== undefined) {
            conditions.push(eq(posts.draftVersion, input.expectedDraftVersion));
          }
          if (input.expectedVersion !== undefined) {
            conditions.push(eq(posts.version, input.expectedVersion));
          }
          const saved =
            tx
              .update(posts)
              .set({
                title: nextTitle,
                slug: nextSlug,
                excerpt: input.excerpt ?? post.excerpt,
                coverMediaId: nextCoverId,
                categoryId: nextCategoryId,
                contentJson: nextDoc,
                wordCount: stats.wordCount,
                readingTimeMinutes: stats.readingTimeMinutes,
                ...protection,
                allowComments: input.allowComments ?? post.allowComments,
                publishedAt:
                  input.publishedAt !== undefined
                    ? input.publishedAt
                      ? new Date(input.publishedAt)
                      : null
                    : post.publishedAt,
                pinned: input.pinned ?? post.pinned,
                draftVersion: sql`${posts.draftVersion} + 1`,
                draftUpdatedAt: now,
                updatedAt: now,
              })
              .where(and(...conditions))
              .run().changes === 1;
          if (!saved) {
            const latest = findPostByIdTx(tx, id);
            throwPostConcurrencyError(
              latest,
              input.expectedVersion !== undefined &&
                latest !== undefined &&
                latest.version !== input.expectedVersion,
            );
          }
          setPostTagsTx(tx, post.id, nextTagIds);
          return findPostByIdTx(tx, id)!;
        }, "immediate"),
      publishAtomic: async (params: PublishPostAtomicInput) =>
        runTx((tx) => {
          const post = findPostByIdTx(tx, params.id);
          if (!post || post.status === "deleted") {
            throw new PostError("not_found", 404, "Post not found");
          }
          assertPostVersions(post, {
            expectedVersion: params.expectedVersion,
            expectedDraftVersion: params.expectedDraftVersion,
          });

          const now = params.now ?? new Date();
          const slug = resolveSlugTx(tx, params.candidateRawSlug, post.id);
          const coverMediaId = assertCoverValidTx(tx, params.candidateCoverId);
          assertInlineMediaValidTx(tx, params.candidateDoc, params.baseOrigin);
          const categoryId = assertCategoryValidTx(tx, params.candidateCategoryId);
          const liveTagIds = getPostTagIdsTx(tx, post.id);
          const tagIds = resolveAndValidateTagIdsTx(
            tx,
            params.tagIds,
            params.tags,
            post.draftSnapshotJson ? post.draftSnapshotJson.tagIds : liveTagIds,
          );

          const publishedAt = resolvePublishDate(post, params.candidatePublishedAt, now);
          const excerpt = params.candidateExcerptRaw || autoExcerpt(params.rendered.text);

          const updated =
            tx
              .update(posts)
              .set({
                slug,
                title: params.candidateTitle,
                excerpt,
                coverMediaId,
                categoryId,
                contentJson: params.candidateDoc,
                contentHtml: params.rendered.html,
                contentText: params.rendered.text,
                tocJson: params.rendered.toc,
                rendererVersion: params.rendered.rendererVersion,
                wordCount: params.rendered.wordCount,
                readingTimeMinutes: params.rendered.readingTimeMinutes,
                status: "published",
                ...draftProtection(post, params.candidateVisibility, params.candidatePasswordHash),
                allowComments: params.candidateAllowComments,
                pinned: params.candidatePinned,
                publishedAt,
                draftSnapshotJson: null,
                draftPasswordHash: null,
                draftBaseVersion: null,
                draftUpdatedAt: null,
                draftVersion: sql`${posts.draftVersion} + 1`,
                updatedAt: now,
                version: sql`${posts.version} + 1`,
              })
              .where(
                and(
                  eq(posts.id, post.id),
                  eq(posts.version, params.expectedVersion),
                  eq(posts.draftVersion, params.expectedDraftVersion),
                ),
              )
              .run().changes === 1;
          if (!updated) {
            const latest = findPostByIdTx(tx, params.id);
            throwPostConcurrencyError(
              latest,
              latest !== undefined && latest.version !== params.expectedVersion,
            );
          }

          setPostTagsTx(tx, post.id, tagIds);
          syncReferencesTx(tx, post.id, params.candidateDoc);
          enqueueSearchTx(tx, post.id);
          reconcileMediaVisibilityTx(tx, now, params.baseOrigin);

          return {
            post: findPostByIdTx(tx, params.id)!,
            nextScheduledAt: findNextScheduledTx(tx, now),
          };
        }, "immediate"),
      withdrawAtomic: async (id, input = {}, baseOrigin) =>
        runTx((tx) => {
          const now = new Date();
          const post = findPostByIdTx(tx, id);
          if (!post || post.status === "deleted") {
            throw new PostError("not_found", 404, "Post not found");
          }

          checkWithdrawVersions(post, input);
          const snap = post.draftSnapshotJson;
          const nextTitle = snap?.title ?? post.title;
          let nextSlug = post.slug;
          if (snap?.slug?.trim()) {
            const parsedSnapSlug = slugSchema.safeParse(snap.slug);
            if (parsedSnapSlug.success && parsedSnapSlug.data !== post.slug) {
              const existing = findPostBySlugTx(tx, parsedSnapSlug.data);
              if (!existing || existing.id === post.id) nextSlug = parsedSnapSlug.data;
            }
          }
          const nextDoc = snap?.contentJson ?? post.contentJson;
          const stats = countWords(plainText(nextDoc));
          const candidateCoverId = snap ? snap.coverMediaId : post.coverMediaId;
          const survivingCoverId =
            candidateCoverId &&
            tx
              .select({ status: media.status })
              .from(media)
              .where(eq(media.id, candidateCoverId))
              .get()?.status === "ready"
              ? candidateCoverId
              : null;
          const candidateCategoryId = snap ? snap.categoryId : post.categoryId;
          const survivingCategoryId =
            candidateCategoryId &&
            tx
              .select({ id: categories.id })
              .from(categories)
              .where(eq(categories.id, candidateCategoryId))
              .get()
              ? candidateCategoryId
              : null;

          const updated =
            tx
              .update(posts)
              .set({
                status: "draft",
                pinned: false,
                publishedAt: null,
                title: nextTitle,
                slug: nextSlug,
                excerpt: snap?.excerpt ?? post.excerpt,
                coverMediaId: survivingCoverId,
                categoryId: survivingCategoryId,
                ...draftProtection(post),
                allowComments: snap?.allowComments ?? post.allowComments,
                contentJson: nextDoc,
                wordCount: stats.wordCount,
                readingTimeMinutes: stats.readingTimeMinutes,
                draftSnapshotJson: null,
                draftPasswordHash: null,
                draftBaseVersion: null,
                draftUpdatedAt: null,
                draftVersion: sql`${posts.draftVersion} + 1`,
                updatedAt: now,
                version: sql`${posts.version} + 1`,
              })
              .where(and(eq(posts.id, post.id), eq(posts.version, post.version)))
              .run().changes === 1;
          if (!updated) {
            throw new PostError("version_conflict", 409, "Post was modified concurrently");
          }
          if (snap) {
            setPostTagsTx(tx, post.id, findExistingTagIdsTx(tx, snap.tagIds));
          }
          enqueueSearchTx(tx, post.id);
          reconcileMediaVisibilityTx(tx, now, baseOrigin);
          return {
            post: findPostByIdTx(tx, id)!,
            nextScheduledAt: findNextScheduledTx(tx, now),
          };
        }, "immediate"),
      discardDraftAtomic: async (id, input, baseOrigin) =>
        runTx((tx) => {
          const now = new Date();
          const post = findPostByIdTx(tx, id);
          if (!post || post.status === "deleted") {
            throw new PostError("not_found", 404, "Post not found");
          }

          assertPostVersions(post, input, true);

          if (post.status === "draft") {
            const deleted =
              tx
                .update(posts)
                .set({
                  status: "deleted",
                  pinned: false,
                  draftSnapshotJson: null,
                  draftPasswordHash: null,
                  draftBaseVersion: null,
                  draftUpdatedAt: null,
                  draftVersion: sql`${posts.draftVersion} + 1`,
                  updatedAt: now,
                  version: sql`${posts.version} + 1`,
                })
                .where(
                  and(
                    eq(posts.id, post.id),
                    eq(posts.status, "draft"),
                    eq(posts.version, post.version),
                    eq(posts.draftVersion, post.draftVersion),
                  ),
                )
                .run().changes === 1;
            if (!deleted) {
              throw new PostError("version_conflict", 409, "Post was modified concurrently");
            }
            reconcileMediaVisibilityTx(tx, now, baseOrigin);
            return { deleted: true as const, nextScheduledAt: findNextScheduledTx(tx, now) };
          }

          if (post.status === "published") {
            const cleared =
              tx
                .update(posts)
                .set({
                  draftSnapshotJson: null,
                  draftPasswordHash: null,
                  draftBaseVersion: null,
                  draftUpdatedAt: null,
                  draftVersion: sql`${posts.draftVersion} + 1`,
                })
                .where(
                  and(
                    eq(posts.id, post.id),
                    eq(posts.status, "published"),
                    eq(posts.version, post.version),
                    eq(posts.draftVersion, post.draftVersion),
                  ),
                )
                .run().changes === 1;
            if (!cleared) {
              throw new PostError("draft_conflict", 409, "Draft was modified concurrently");
            }
            reconcileMediaVisibilityTx(tx, now, baseOrigin);
            return {
              deleted: false as const,
              post: findPostByIdTx(tx, id)!,
              nextScheduledAt: findNextScheduledTx(tx, now),
            };
          }

          throw new PostError(
            "version_conflict",
            409,
            "Cannot discard draft for this post status",
            {
              currentStatus: post.status,
              currentVersion: post.version,
              currentDraftVersion: post.draftVersion,
            },
          );
        }, "immediate"),
      deleteAtomic: async (id, baseOrigin) =>
        runTx((tx) => {
          const now = new Date();
          const deleted =
            tx
              .update(posts)
              .set({
                status: "deleted",
                pinned: false,
                draftSnapshotJson: null,
                draftPasswordHash: null,
                draftBaseVersion: null,
                draftUpdatedAt: null,
                draftVersion: sql`${posts.draftVersion} + 1`,
                updatedAt: now,
                version: sql`${posts.version} + 1`,
              })
              .where(and(eq(posts.id, id), ne(posts.status, "deleted")))
              .run().changes === 1;
          if (deleted) {
            enqueueSearchTx(tx, id);
            reconcileMediaVisibilityTx(tx, now, baseOrigin);
          }
          return { deleted, nextScheduledAt: findNextScheduledTx(tx, now) };
        }, "immediate"),
      reconcileScheduledAtomic: async ({ now, dueSince, baseOrigin }) =>
        runTx((tx) => {
          reconcileMediaVisibilityTx(tx, now, baseOrigin);
          const newlyLive = dueSince
            ? tx
                .select({
                  id: posts.id,
                  title: posts.title,
                  excerpt: posts.excerpt,
                  contentText: posts.contentText,
                })
                .from(posts)
                .where(
                  and(
                    indexable(now),
                    gte(posts.publishedAt, dueSince),
                    lte(posts.publishedAt, now),
                  ),
                )
                .all()
            : [];
          for (const doc of newlyLive) enqueueSearchTx(tx, doc.id);
          return { newlyLive, nextScheduledAt: findNextScheduledTx(tx, now) };
        }, "immediate"),
    },
    media: {
      findById: async (id) => db.select().from(media).where(eq(media.id, id)).get(),
      findByIds: async (ids) => {
        const result = new Map<string, Media>();
        if (!ids.length) return result;
        const rows = db
          .select()
          .from(media)
          .where(inArray(media.id, [...new Set(ids)]))
          .all();
        for (const row of rows) result.set(row.id, row);
        return result;
      },
      findBySha256: async (hash) => findBySha256Sync(hash),
      findReadyByHashes: async (hashes) =>
        hashes.length
          ? db
              .select()
              .from(media)
              .where(and(eq(media.status, "ready"), inArray(media.sha256, hashes)))
              .all()
          : [],
      listReady: async () =>
        db
          .select()
          .from(media)
          .where(eq(media.status, "ready"))
          .orderBy(desc(media.createdAt), desc(media.id))
          .all(),
      claimPending: async (row) =>
        db
          .insert(media)
          .values(row)
          .onConflictDoNothing({ target: media.sha256 })
          .returning()
          .get() ?? findBySha256Sync(row.sha256)!,
      markReady: async (id) =>
        db
          .update(media)
          .set({ status: "ready" })
          .where(and(eq(media.id, id), eq(media.status, "pending")))
          .returning()
          .get(),
      markDeleting: async (id) =>
        db
          .update(media)
          .set({ status: "deleting", visibility: "private" })
          .where(eq(media.id, id))
          .run().changes === 1,
      markDeletingIfUnusedAtomic: async (id, baseOrigin) =>
        runTx((tx) => {
          const existing = tx.select().from(media).where(eq(media.id, id)).get();
          if (!existing) return null;
          if (existing.status !== "deleting") {
            if (collectOtherMediaTx(tx, false, baseOrigin).has(id))
              throw new MediaConflictError(
                "media_in_use",
                409,
                "Media is referenced by a page or moment",
              );
            const activePosts = tx
              .select({
                coverMediaId: posts.coverMediaId,
                contentJson: posts.contentJson,
                draftSnapshotJson: posts.draftSnapshotJson,
              })
              .from(posts)
              .where(ne(posts.status, "deleted"))
              .all();
            for (const post of activePosts) {
              if (isMediaReferencedByPost(post, id, baseOrigin)) {
                throw new MediaConflictError(
                  "media_in_use",
                  409,
                  "This media is referenced by a post or draft and cannot be deleted",
                );
              }
            }
            tx.update(media)
              .set({ status: "deleting", visibility: "private" })
              .where(eq(media.id, id))
              .run();
          }
          return existing;
        }, "immediate"),
      deleteById: async (id) => db.delete(media).where(eq(media.id, id)).run().changes === 1,
    },
    settings: {
      getAll: async () => getAllSettingsTx(db),
      get: async (key) =>
        db.select().from(siteSettings).where(eq(siteSettings.key, key)).get()?.valueJson,
      setMany: async (values) => {
        runTx((tx) => writeSettingsTx(tx, values), "immediate");
      },
      seedIfEmpty: async (values) => {
        runTx((tx) => {
          if (
            !tx
              .select({ key: siteSettings.key })
              .from(siteSettings)
              .where(sql`substr(${siteSettings.key}, 1, 2) != '__'`)
              .limit(1)
              .get()
          ) {
            writeSettingsTx(tx, values);
          }
        }, "immediate");
      },
    },
    taxonomy: {
      listCategories: async () =>
        db.select().from(categories).orderBy(categories.sortOrder, categories.name).all(),
      listTags: async () => db.select().from(tags).orderBy(tags.name).all(),
      findCategoryById: async (id) =>
        db.select().from(categories).where(eq(categories.id, id)).get(),
      findCategoryBySlug: async (slug) =>
        db.select().from(categories).where(eq(categories.slug, slug)).get(),
      findTagById: async (id) => db.select().from(tags).where(eq(tags.id, id)).get(),
      findTagBySlug: async (slug) => db.select().from(tags).where(eq(tags.slug, slug)).get(),
      listCategoriesWithCounts: async ({ publishedOnly = false, now = new Date() } = {}) => {
        const allCategories = db
          .select()
          .from(categories)
          .orderBy(categories.sortOrder, categories.name)
          .all();
        const postCondition = publishedOnly ? discoverable(now) : ne(posts.status, "deleted");
        const counts = db
          .select({ categoryId: posts.categoryId, total: count() })
          .from(posts)
          .where(postCondition)
          .groupBy(posts.categoryId)
          .all();
        const countMap = new Map<string, number>();
        for (const row of counts) {
          if (row.categoryId) countMap.set(row.categoryId, row.total);
        }
        return enrichCategoryTree(allCategories, countMap).flat;
      },
      listTagsWithCounts: async ({ publishedOnly = false, now = new Date() } = {}) => {
        const allTags = db.select().from(tags).orderBy(tags.name).all();
        const postCondition = publishedOnly ? discoverable(now) : ne(posts.status, "deleted");
        const counts = db
          .select({ tagId: postTags.tagId, total: count() })
          .from(postTags)
          .innerJoin(posts, eq(posts.id, postTags.postId))
          .where(postCondition)
          .groupBy(postTags.tagId)
          .all();
        const countMap = new Map(counts.map((row) => [row.tagId, row.total]));
        return allTags.map((tag) => ({ ...tag, postCount: countMap.get(tag.id) ?? 0 }));
      },
      createCategory: async ({ name, slug, parentId = null, description = "", sortOrder = 0 }) =>
        runTx((tx) => {
          const all = tx.select().from(categories).all();
          const targetParentId = parentId ?? null;
          validateCategoryParent(all, null, targetParentId);
          const targetSlug = slug ?? slugifyTaxonomy(name);
          if (all.some((cat) => cat.slug === targetSlug)) {
            throw new TaxonomyError("category_exists", 409, "Category already exists");
          }
          return tx
            .insert(categories)
            .values({ name, slug: targetSlug, parentId: targetParentId, description, sortOrder })
            .returning()
            .get();
        }, "immediate"),
      updateCategory: async (id, input) =>
        runTx((tx) => {
          const all = tx.select().from(categories).all();
          const current = all.find((cat) => cat.id === id);
          if (!current) return undefined;
          const nextParentId =
            input.parentId !== undefined ? (input.parentId ?? null) : current.parentId;
          if (input.parentId !== undefined) {
            validateCategoryParent(all, id, nextParentId);
          }
          const nextSlug = input.slug !== undefined ? input.slug : current.slug;
          if (
            nextSlug !== current.slug &&
            all.some((cat) => cat.id !== id && cat.slug === nextSlug)
          ) {
            throw new TaxonomyError("category_exists", 409, "Category slug already exists");
          }
          return tx
            .update(categories)
            .set({
              name: input.name ?? current.name,
              slug: nextSlug,
              parentId: nextParentId,
              description: input.description ?? current.description,
              sortOrder: input.sortOrder ?? current.sortOrder,
            })
            .where(eq(categories.id, id))
            .returning()
            .get();
        }, "immediate"),
      deleteCategory: async (id) =>
        db.delete(categories).where(eq(categories.id, id)).run().changes === 1,
      createTag: async ({ name, slug }) =>
        runTx((tx) => {
          const targetSlug = slug ?? slugifyTaxonomy(name);
          if (
            tx.select({ id: tags.id }).from(tags).where(eq(tags.slug, targetSlug)).limit(1).get()
          ) {
            throw new TaxonomyError("tag_exists", 409, "Tag already exists");
          }
          return tx.insert(tags).values({ name, slug: targetSlug }).returning().get();
        }, "immediate"),
      updateTag: async (id, input) =>
        runTx((tx) => {
          const current = tx.select().from(tags).where(eq(tags.id, id)).get();
          if (!current) return undefined;
          const nextSlug = input.slug !== undefined ? input.slug : current.slug;
          if (nextSlug !== current.slug) {
            const clash = tx
              .select({ id: tags.id })
              .from(tags)
              .where(eq(tags.slug, nextSlug))
              .limit(1)
              .get();
            if (clash && clash.id !== id) {
              throw new TaxonomyError("tag_exists", 409, "Tag slug already exists");
            }
          }
          return tx
            .update(tags)
            .set({
              name: input.name ?? current.name,
              slug: nextSlug,
            })
            .where(eq(tags.id, id))
            .returning()
            .get();
        }, "immediate"),
      deleteTag: async (id) => db.delete(tags).where(eq(tags.id, id)).run().changes === 1,
      ensureCategory: async (name, slug = slugifyTaxonomy(name)) =>
        db.insert(categories).values({ name, slug }).onConflictDoNothing().returning().get() ??
        db.select().from(categories).where(eq(categories.slug, slug)).get()!,
      ensureTags: async (names) => runTx((tx) => ensureTagsTx(tx, names)),
      getPostTags: async (postId) =>
        db
          .select(getTableColumns(tags))
          .from(postTags)
          .innerJoin(tags, eq(tags.id, postTags.tagId))
          .where(eq(postTags.postId, postId))
          .orderBy(tags.name)
          .all(),
      getTagsForPosts: async (postIds) => {
        const result = new Map<string, Tag[]>();
        if (!postIds.length) return result;
        const rows = db
          .select({ postId: postTags.postId, tag: getTableColumns(tags) })
          .from(postTags)
          .innerJoin(tags, eq(tags.id, postTags.tagId))
          .where(inArray(postTags.postId, [...postIds]))
          .orderBy(tags.name)
          .all();
        for (const row of rows) {
          const list = result.get(row.postId) ?? [];
          list.push(row.tag);
          result.set(row.postId!, list);
        }
        return result;
      },
      setPostTags: async (postId, tagIds) => {
        runTx((tx) => setPostTagsTx(tx, postId, tagIds));
      },
    },
    comments: {
      findById: async (id) => db.select().from(comments).where(eq(comments.id, id)).get(),
      create: async (row) => db.insert(comments).values(row).returning().get(),
      createAtomic: async (params: CreateCommentAtomicInput): Promise<CreateCommentAtomicResult> =>
        runTx((tx) => {
          const { now, data } = params;
          const isAdmin = Boolean(params.adminUser);
          const { target } = params;
          const column = target.kind === "post" ? "postId" : "pageId";
          assertCommentableTx(tx, target, now, isAdmin, params.canReadPost);
          const cfg = params.resolveSettings(getAllSettingsTx(tx)).comments;
          if (params.idempotency) {
            const record = getIdempotencyTx(tx, params.idempotency.scopeKey, now);
            if (record) {
              if (record.requestHash !== params.idempotency.requestHash) {
                throw new CommentError(
                  "comment_idempotency_mismatch",
                  409,
                  "Submission payload differs for existing submission ID",
                );
              }
              const commentId = (record.responseJson as { commentId?: string } | null)?.commentId;
              const existing = commentId
                ? tx.select().from(comments).where(eq(comments.id, commentId)).get()
                : undefined;
              if (
                !existing ||
                existing[column] !== target.id ||
                existing.status === "deleted" ||
                existing.status === "spam"
              ) {
                throw new CommentError(
                  "comment_already_processed",
                  409,
                  "This comment submission was already processed",
                );
              }
              const parent = existing.replyToId
                ? tx.select().from(comments).where(eq(comments.id, existing.replyToId)).get()
                : undefined;
              return {
                comment: existing,
                replyToAuthorName: parent?.authorName ?? null,
                gravatarEnabled: cfg.gravatarEnabled,
                replayed: true,
              };
            }
          }

          const flaggedForModeration = isAdmin
            ? false
            : validateCommentSubmissionPolicy(params, cfg);

          let resolvedRootId: string | null = null;
          let resolvedReplyToId: string | null = null;
          let replyToAuthorName: string | null = null;
          const targetParentId = data.replyToId ?? data.rootId ?? null;
          if (targetParentId) {
            const parent = tx.select().from(comments).where(eq(comments.id, targetParentId)).get();
            const root = parent?.rootId
              ? tx.select().from(comments).where(eq(comments.id, parent.rootId)).get()
              : undefined;
            const resolved = validateCommentReplyParent(
              parent,
              root,
              target.id,
              column,
              data.rootId,
              isAdmin,
            );
            resolvedRootId = resolved.rootId;
            resolvedReplyToId = resolved.replyToId;
            replyToAuthorName = resolved.replyToAuthorName;
          }

          let status: "approved" | "pending";
          if (isAdmin) {
            status = "approved";
          } else if (flaggedForModeration || cfg.moderation === "all") {
            status = "pending";
          } else if (cfg.moderation === "none") {
            status = "approved";
          } else {
            const hasApproved = Boolean(
              tx
                .select({ id: comments.id })
                .from(comments)
                .where(
                  and(
                    eq(comments.visitorTokenHash, params.visitorTokenHash),
                    eq(comments.status, "approved"),
                  ),
                )
                .limit(1)
                .get(),
            );
            status = hasApproved ? "approved" : "pending";
          }

          const inserted = tx
            .insert(comments)
            .values({
              [column]: target.id,
              rootId: resolvedRootId,
              replyToId: resolvedReplyToId,
              userId: isAdmin ? params.adminUser!.id : null,
              isAuthor: isAdmin,
              authorName: isAdmin ? params.adminUser!.name : data.authorName,
              authorEmail: params.authorEmail,
              authorEmailHash: params.authorEmailHash,
              authorUrl: data.authorUrl ?? null,
              visitorTokenHash: isAdmin ? null : params.visitorTokenHash,
              ipHash: params.ipHash,
              contentMd: data.contentMd,
              contentHtml: params.renderedHtml,
              status,
            })
            .returning()
            .get();

          if (params.idempotency) {
            setIdempotencyTx(tx, {
              scopeKey: params.idempotency.scopeKey,
              requestHash: params.idempotency.requestHash,
              statusCode: 201,
              responseJson: { commentId: inserted.id },
              expiresAt: new Date(now.getTime() + 86_400_000),
            });
          }

          return {
            comment: inserted,
            replyToAuthorName,
            gravatarEnabled: cfg.gravatarEnabled,
            replayed: false,
          };
        }, "immediate"),
      listApproved: async (target) =>
        db
          .select()
          .from(comments)
          .where(
            and(
              eq(target.kind === "post" ? comments.postId : comments.pageId, target.id),
              eq(comments.status, "approved"),
            ),
          )
          .orderBy(asc(comments.createdAt), asc(comments.id))
          .all(),
      listPendingByVisitor: async (target, visitorTokenHash) =>
        db
          .select()
          .from(comments)
          .where(
            and(
              eq(target.kind === "post" ? comments.postId : comments.pageId, target.id),
              eq(comments.status, "pending"),
              eq(comments.visitorTokenHash, visitorTokenHash),
            ),
          )
          .orderBy(asc(comments.createdAt), asc(comments.id))
          .all(),
      listAdmin: async ({ status, postId, pageId } = {}) => {
        const conditions = [ne(comments.status, "deleted")];
        if (status) conditions.push(eq(comments.status, status));
        if (pageId) conditions.push(eq(comments.pageId, pageId));
        if (postId) conditions.push(eq(comments.postId, postId));
        return db
          .select({
            ...getTableColumns(comments),
            targetKind: sql<
              "post" | "page"
            >`case when ${comments.postId} is null then 'page' else 'post' end`,
            targetId: sql<string>`coalesce(${comments.postId},${comments.pageId})`,
            targetTitle: sql<string>`coalesce(${posts.title},${pages.title})`,
            targetSlug: sql<string>`coalesce(${posts.slug},${pages.slug})`,
            targetStatus: sql<string>`coalesce(${posts.status},${pages.status})`,
          })
          .from(comments)
          .leftJoin(posts, eq(comments.postId, posts.id))
          .leftJoin(pages, eq(comments.pageId, pages.id))
          .where(and(...conditions))
          .orderBy(desc(comments.createdAt), desc(comments.id))
          .all();
      },
      listAllActive: async () =>
        db
          .select()
          .from(comments)
          .where(ne(comments.status, "deleted"))
          .orderBy(desc(comments.createdAt), desc(comments.id))
          .all(),
      countByStatus: async () =>
        mapCommentStatusCounts(
          db
            .select({ status: comments.status, total: count() })
            .from(comments)
            .where(ne(comments.status, "deleted"))
            .groupBy(comments.status)
            .all(),
        ),
      getPublicApprovedStats: async (now = new Date()) => {
        const row = db
          .select({
            totalComments: count(),
            latestCommentAt: sql<number | bigint | null>`max(${comments.createdAt})`,
          })
          .from(comments)
          .leftJoin(posts, eq(comments.postId, posts.id))
          .leftJoin(pages, eq(comments.pageId, pages.id))
          .where(
            and(eq(comments.status, "approved"), or(indexable(now), eq(pages.status, "published"))),
          )
          .get();
        return {
          totalComments: Number(row?.totalComments ?? 0),
          latestCommentAt:
            row?.latestCommentAt != null ? new Date(Number(row.latestCommentAt)) : null,
        };
      },
      countApprovedForPosts: async (postIds) => {
        const result = new Map<string, number>();
        if (!postIds.length) return result;
        const rows = db
          .select({ postId: comments.postId, total: count() })
          .from(comments)
          .where(and(eq(comments.status, "approved"), inArray(comments.postId, [...postIds])))
          .groupBy(comments.postId)
          .all();
        for (const row of rows) result.set(row.postId!, row.total);
        return result;
      },
      updateStatus: async (id, status) =>
        db
          .update(comments)
          .set({ status, updatedAt: new Date() })
          .where(eq(comments.id, id))
          .returning()
          .get(),
      replyAsAuthor: async (parentId, reply) =>
        runTx((tx): { reply: Comment; parentApproved: boolean } | undefined => {
          const parent = tx.select().from(comments).where(eq(comments.id, parentId)).get();
          if (!parent || parent.status === "deleted") return undefined;
          assertCommentableTx(
            tx,
            parent.postId !== null
              ? { kind: "post", id: parent.postId }
              : { kind: "page", id: parent.pageId! },
            new Date(),
            true,
          );
          if (parent.status === "spam")
            throw new CommentError(
              "comment_already_processed",
              409,
              "Cannot reply to a spam comment",
            );
          let parentApproved = false;
          if (parent.status === "pending") {
            tx.update(comments)
              .set({ status: "approved", updatedAt: new Date() })
              .where(eq(comments.id, parent.id))
              .run();
            parentApproved = true;
          }
          const inserted = tx
            .insert(comments)
            .values({
              ...reply,
              postId: parent.postId,
              pageId: parent.pageId,
              rootId: parent.rootId ?? parent.id,
              replyToId: parent.id,
              isAuthor: true,
              status: "approved",
            })
            .returning()
            .get();
          return { reply: inserted, parentApproved };
        }, "immediate"),
    },
    idempotency: {
      get: async (scopeKey, now = new Date()) => getIdempotencyTx(db, scopeKey, now),
      set: async (record) => {
        setIdempotencyTx(db, record);
      },
    },
    admins: {
      setupRequired: async () => setupRequiredSync(),
      findById: async (id) => db.select().from(users).where(eq(users.id, id)).get(),
      findPrimaryAdmin: async () => db.select().from(users).where(eq(users.role, "admin")).get(),
      claim: async (user, passwordHash, initialSettings) =>
        runTx((tx) => {
          if (tx.select({ id: users.id }).from(users).limit(1).get()) {
            throw new Error("Setup is closed");
          }
          if (initialSettings && Object.keys(initialSettings).length > 0) {
            writeSettingsTx(tx, initialSettings);
          }
          const created = tx
            .insert(users)
            .values({ ...user, emailVerified: true, role: "admin" })
            .returning()
            .get();
          tx.insert(accounts)
            .values({
              accountId: created.id,
              providerId: "credential",
              userId: created.id,
              password: passwordHash,
            })
            .run();
          return created.id;
        }, "immediate"),
      resetAllTwoFactor: async () =>
        runTx((tx) => {
          const deleted = Number(tx.delete(twoFactors).run().changes);
          const updated = Number(
            tx
              .update(users)
              .set({ twoFactorEnabled: false, updatedAt: new Date() })
              .where(eq(users.twoFactorEnabled, true))
              .run().changes,
          );
          tx.delete(sessions).run();
          tx.delete(verifications)
            .where(
              or(
                like(verifications.identifier, "2fa-%"),
                like(verifications.identifier, "trust-device-%"),
              ),
            )
            .run();
          return Math.max(deleted, updated);
        }, "immediate"),
    },
  };
}
