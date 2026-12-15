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
import type { PenriaPostgresDatabase } from "./client";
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

type PgExecutor =
  | PenriaPostgresDatabase
  | Parameters<Parameters<PenriaPostgresDatabase["transaction"]>[0]>[0];

// Always acquire advisory locks in ascending ID order to avoid deadlocks.
const LOCK_POST_SEQ = 7015201;
const LOCK_MEDIA_VISIBILITY = 7015202;
const LOCK_ADMIN_CLAIM = 7015203;
const LOCK_TAXONOMY = 7015204;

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

function isPgUniqueViolation(error: unknown, constraintHint?: string): boolean {
  const err = error as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  const code = err?.code ?? err?.cause?.code;
  if (code !== "23505") return false;
  if (!constraintHint) return true;
  const constraint = err?.constraint ?? err?.cause?.constraint ?? "";
  return constraint.includes(constraintHint);
}

function mapSlugError(error: unknown): never {
  if (isPgUniqueViolation(error, "slug")) {
    throw new PostError("slug_conflict", 409, "Slug already in use");
  }
  throw error;
}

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

const publishedAtDescNullsLast = sql`${posts.publishedAt} DESC NULLS LAST`;

async function findPostByIdTx(tx: PgExecutor, id: string): Promise<Post | undefined> {
  const [row] = await tx.select().from(posts).where(eq(posts.id, id)).limit(1);
  return row;
}

async function findPostBySlugTx(tx: PgExecutor, slug: string): Promise<Post | undefined> {
  const [row] = await tx.select().from(posts).where(eq(posts.slug, slug)).limit(1);
  return row;
}

async function assertCommentableTx(
  tx: PgExecutor,
  target: CreateCommentAtomicInput["target"],
  now: Date,
  isAdmin: boolean,
  canReadPost?: CreateCommentAtomicInput["canReadPost"],
) {
  const entity =
    target.kind === "post"
      ? (await tx.select().from(posts).where(eq(posts.id, target.id)).for("share"))[0]
      : (await tx.select().from(pages).where(eq(pages.id, target.id)).for("share"))[0];
  assertCommentableEntity(entity, now, isAdmin, canReadPost);
}

async function listPublishedTx(tx: PgExecutor, now: Date): Promise<PublishedPost[]> {
  return tx
    .select(publishedColumns)
    .from(posts)
    .where(indexable(now))
    .orderBy(desc(posts.pinned), publishedAtDescNullsLast, asc(posts.id));
}

async function findNextScheduledTx(tx: PgExecutor, now: Date): Promise<Date | null> {
  const [row] = await tx
    .select({ next: min(posts.publishedAt) })
    .from(posts)
    .where(and(eq(posts.status, "published"), gt(posts.publishedAt, now)));
  return row?.next ?? null;
}

async function getAllSettingsTx(tx: PgExecutor): Promise<Settings> {
  const rows = await tx
    .select()
    .from(siteSettings)
    .where(sql`left(${siteSettings.key}, 2) <> '__'`);
  return Object.fromEntries(rows.map((r) => [r.key, r.valueJson]));
}

async function writeSettingsTx(tx: PgExecutor, values: Settings): Promise<void> {
  const now = new Date();
  for (const [key, valueJson] of Object.entries(values)) {
    await tx
      .insert(siteSettings)
      .values({ key, valueJson, updatedAt: now })
      .onConflictDoUpdate({ target: siteSettings.key, set: { valueJson, updatedAt: now } });
  }
}

async function nextPostSequenceTx(tx: PgExecutor): Promise<number> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_POST_SEQ})`);
  const [storedRow] = await tx
    .select({ valueJson: siteSettings.valueJson })
    .from(siteSettings)
    .where(eq(siteSettings.key, POST_SLUG_SEQ_KEY))
    .limit(1);
  const storedSeq =
    typeof storedRow?.valueJson === "number" && Number.isSafeInteger(storedRow.valueJson)
      ? storedRow.valueJson
      : 0;
  const [maxRow] = await tx
    .select({
      maxNumeric: sql<string | number | null>`coalesce(max(CAST(${posts.slug} AS BIGINT)), 0)`,
    })
    .from(posts)
    .where(sql`${posts.slug} ~ '^[0-9]+$' AND length(${posts.slug}) <= 15`);
  const nextSeq = Math.max(storedSeq, Number(maxRow?.maxNumeric ?? 0)) + 1;
  const now = new Date();
  await tx
    .insert(siteSettings)
    .values({ key: POST_SLUG_SEQ_KEY, valueJson: nextSeq, updatedAt: now })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { valueJson: nextSeq, updatedAt: now },
    });
  return nextSeq;
}

async function resolveSlugTx(
  tx: PgExecutor,
  explicitSlug: string | undefined,
  excludePostId?: string,
): Promise<string> {
  const trimmed = explicitSlug?.trim();
  if (trimmed) {
    const parsed = slugSchema.safeParse(trimmed);
    if (!parsed.success) throw new PostError("invalid_slug", 400, "Invalid slug format");
    const existing = await findPostBySlugTx(tx, parsed.data);
    if (existing && existing.id !== excludePostId) {
      throw new PostError("slug_conflict", 409, "Slug already in use");
    }
    return parsed.data;
  }
  const [strategyRow] = await tx
    .select({ valueJson: siteSettings.valueJson })
    .from(siteSettings)
    .where(eq(siteSettings.key, "slugStrategy"))
    .limit(1);
  if (strategyRow?.valueJson === "sequence") {
    while (true) {
      const candidate = String(await nextPostSequenceTx(tx));
      if (!(await findPostBySlugTx(tx, candidate))) return candidate;
    }
  }
  while (true) {
    const candidate = generateShortId();
    if (!(await findPostBySlugTx(tx, candidate))) return candidate;
  }
}

async function assertCoverValidTx(
  tx: PgExecutor,
  coverMediaId: string | null | undefined,
): Promise<string | null> {
  if (!coverMediaId) return null;
  const [item] = await tx.select().from(media).where(eq(media.id, coverMediaId)).limit(1);
  if (item?.status !== "ready") {
    throw new PostError("invalid_media", 400, "Cover media does not exist or is not ready");
  }
  return item.id;
}

async function assertInlineMediaValidTx(
  tx: PgExecutor,
  doc: TiptapDoc | string,
  baseOrigin?: string,
): Promise<void> {
  const referenced = extractContentMediaIds(doc, baseOrigin);
  if (!referenced.length) return;
  const rows = await tx
    .select({ id: media.id, status: media.status })
    .from(media)
    .where(inArray(media.id, referenced));
  const readySet = new Set(rows.filter((r) => r.status === "ready").map((r) => r.id));
  const missingMediaIds = referenced.filter((mediaId) => !readySet.has(mediaId));
  if (missingMediaIds.length > 0) {
    throw new PostError("stale_media", 409, "One or more referenced media files no longer exist", {
      missingMediaIds,
    });
  }
}

async function assertCategoryValidTx(
  tx: PgExecutor,
  categoryId: string | null | undefined,
): Promise<string | null> {
  if (!categoryId) return null;
  const [cat] = await tx
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.id, categoryId))
    .limit(1);
  if (!cat) throw new PostError("invalid_category", 400, "Category does not exist");
  return cat.id;
}

async function findExistingTagIdsTx(tx: PgExecutor, ids: readonly string[]): Promise<string[]> {
  if (!ids.length) return [];
  const unique = [...new Set(ids)];
  const rows = await tx.select({ id: tags.id }).from(tags).where(inArray(tags.id, unique));
  return rows.map((row) => row.id);
}

async function ensureTagsTx(tx: PgExecutor, names: readonly string[]): Promise<Tag[]> {
  const uniqueNames = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  const result: Tag[] = [];
  for (const name of uniqueNames) {
    const slug = slugifyTaxonomy(name);
    const [inserted] = await tx
      .insert(tags)
      .values({ name, slug })
      .onConflictDoNothing()
      .returning();
    if (inserted) {
      result.push(inserted);
      continue;
    }
    const [existing] = await tx.select().from(tags).where(eq(tags.slug, slug)).limit(1);
    if (existing) result.push(existing);
  }
  return result;
}

async function resolveAndValidateTagIdsTx(
  tx: PgExecutor,
  tagIds: string[] | undefined,
  tagNames: string[] | undefined,
  fallback: string[],
): Promise<string[]> {
  const explicitIds = tagIds === undefined && tagNames === undefined ? fallback : (tagIds ?? []);
  const uniqueExplicit = [...new Set(explicitIds)];
  if (uniqueExplicit.length > 0) {
    const existing = new Set(await findExistingTagIdsTx(tx, uniqueExplicit));
    const missingTagIds = uniqueExplicit.filter((id) => !existing.has(id));
    if (missingTagIds.length > 0) {
      throw new PostError("stale_tags", 409, "One or more selected tags no longer exist", {
        missingTagIds,
      });
    }
  }
  const resolved = new Set<string>(uniqueExplicit);
  if (tagNames?.length) {
    for (const tag of await ensureTagsTx(tx, tagNames)) resolved.add(tag.id);
  }
  return [...resolved];
}

async function getPostTagIdsTx(tx: PgExecutor, postId: string): Promise<string[]> {
  const rows = await tx
    .select({ tagId: postTags.tagId })
    .from(postTags)
    .where(eq(postTags.postId, postId));
  return rows.map((r) => r.tagId);
}

async function setPostTagsTx(
  tx: PgExecutor,
  postId: string,
  tagIds: readonly string[],
): Promise<void> {
  await tx.delete(postTags).where(eq(postTags.postId, postId));
  if (tagIds.length) {
    await tx.insert(postTags).values([...new Set(tagIds)].map((tagId) => ({ postId, tagId })));
  }
}

async function syncReferencesTx(tx: PgExecutor, postId: string, doc: TiptapDoc): Promise<void> {
  const targets = extractDiaryLinkIds(doc).map((targetSourceId) => ({
    targetSourceType: "moodiary",
    targetSourceId,
  }));
  await tx.delete(postReferences).where(eq(postReferences.sourcePostId, postId));
  if (targets.length) {
    await tx
      .insert(postReferences)
      .values(targets.map((target) => ({ ...target, sourcePostId: postId })))
      .onConflictDoNothing();
  }
}

async function setPublicMediaIdsTx(tx: PgExecutor, publicIds: readonly string[]): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
  if (!publicIds.length) {
    await tx.update(media).set({ visibility: "private" }).where(eq(media.visibility, "public"));
    return;
  }
  const uniqueIds = [...new Set(publicIds)];
  await tx
    .update(media)
    .set({ visibility: "public" })
    .where(and(inArray(media.id, uniqueIds), eq(media.visibility, "private")));
  await tx
    .update(media)
    .set({ visibility: "private" })
    .where(and(notInArray(media.id, uniqueIds), eq(media.visibility, "public")));
}

async function collectOtherMediaTx(tx: PgExecutor, publicOnly: boolean, baseOrigin?: string) {
  const ids = new Set<string>();
  const pageRows = await tx
    .select({ doc: pages.contentJson })
    .from(pages)
    .where(publicOnly ? eq(pages.status, "published") : undefined);
  for (const row of pageRows)
    for (const id of extractReferencedMediaIds(row.doc, baseOrigin)) ids.add(id);
  const notes = await tx
    .select({ md: moments.contentMd })
    .from(moments)
    .where(publicOnly ? eq(moments.visibility, "public") : undefined);
  for (const row of notes) for (const id of extractMomentMediaIds(row.md, baseOrigin)) ids.add(id);
  return ids;
}
async function enqueueSearchTx(tx: PgExecutor, id: string) {
  const post = await findPostByIdTx(tx, id);
  await tx
    .insert(outboxEvents)
    .values({ eventType: "post.synced", postId: id, postVersion: post!.version, payloadJson: {} });
}
async function reconcileMediaVisibilityTx(
  tx: PgExecutor,
  now: Date,
  baseOrigin?: string,
): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
  const publicMediaIds = await collectOtherMediaTx(tx, true, baseOrigin);
  for (const post of await tx
    .select({ coverMediaId: posts.coverMediaId, contentJson: posts.contentJson })
    .from(posts)
    .where(and(live(now), ne(posts.visibility, "private"), isNull(posts.passwordHash)))) {
    if (post.coverMediaId) publicMediaIds.add(post.coverMediaId);
    for (const id of extractReferencedMediaIds(post.contentJson, baseOrigin)) {
      publicMediaIds.add(id);
    }
  }
  await setPublicMediaIdsTx(tx, [...publicMediaIds]);
}

async function getIdempotencyTx(
  tx: PgExecutor,
  scopeKey: string,
  now: Date,
): Promise<IdempotencyRecord | undefined> {
  const [row] = await tx
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.scopeKey, scopeKey), gt(idempotencyKeys.expiresAt, now)))
    .limit(1);
  return row;
}

async function setIdempotencyTx(tx: PgExecutor, record: IdempotencyRecord): Promise<void> {
  await tx
    .insert(idempotencyKeys)
    .values(record)
    .onConflictDoUpdate({
      target: idempotencyKeys.scopeKey,
      set: {
        requestHash: record.requestHash,
        statusCode: record.statusCode,
        responseJson: record.responseJson,
        expiresAt: record.expiresAt,
      },
    });
}

async function lookupIdempotentCreateTx(
  tx: PgExecutor,
  idempotency: { scopeKey: string; requestHash: string },
  now: Date,
): Promise<CreatePostAtomicResult | null> {
  const existingKey = await getIdempotencyTx(tx, idempotency.scopeKey, now);
  if (!existingKey) return null;
  const postId = (existingKey.responseJson as { postId?: string } | null)?.postId;
  const existingPost = postId ? await findPostByIdTx(tx, postId) : undefined;
  return resolveIdempotentPostCreate(existingKey, existingPost, idempotency.requestHash);
}

async function setPinnedWithVersionTx(
  tx: PgExecutor,
  id: string,
  version: number,
  pinned: boolean,
  expectedDraftVersion?: number,
): Promise<boolean> {
  const conditions = [eq(posts.id, id), eq(posts.version, version)];
  if (expectedDraftVersion !== undefined) {
    conditions.push(eq(posts.draftVersion, expectedDraftVersion));
  }
  const whereClause = and(...conditions);
  const [current] = await tx
    .select({
      draftSnapshotJson: posts.draftSnapshotJson,
      draftBaseVersion: posts.draftBaseVersion,
    })
    .from(posts)
    .where(whereClause)
    .limit(1);
  if (!current) return false;
  const nextSnapshot = current.draftSnapshotJson ? { ...current.draftSnapshotJson, pinned } : null;
  const nextBaseVersion =
    current.draftBaseVersion === version ? version + 1 : current.draftBaseVersion;
  const updated = await tx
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
    .returning({ id: posts.id });
  return updated.length === 1;
}

export function createPostgresRepositories(db: PenriaPostgresDatabase): Repositories {
  async function findBySha256(hash: string): Promise<Media | undefined> {
    const [row] = await db.select().from(media).where(eq(media.sha256, hash)).limit(1);
    return row;
  }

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
              tag ? sql`${moments.tags} @> ${JSON.stringify([tag])}::jsonb` : undefined,
            ),
          )
          .orderBy(desc(moments.pinned), desc(moments.createdAt), desc(moments.id))
          .limit(pageSize + (lookahead ? 1 : 0))
          .offset((page - 1) * pageSize),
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
        const [row] = await db
          .select({ latestAt: sql<Date | string | null>`max(${moments.createdAt})` })
          .from(moments)
          .where(eq(moments.visibility, "public"));
        const raw = row?.latestAt;
        return raw instanceof Date ? raw : raw ? new Date(raw) : null;
      },
      listDistinctPublicTags: async () =>
        (
          await db.execute<{ tag: string }>(
            sql`select distinct jsonb_array_elements_text(tags) as tag from moments where visibility='public' order by tag`,
          )
        ).rows.map((row) => row.tag),
      getById: async (id) =>
        (await db.select().from(moments).where(eq(moments.id, id)).limit(1))[0],
      create: async (input, baseOrigin) =>
        db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
          await assertInlineMediaValidTx(tx, input.contentMd, baseOrigin);
          const [row] = await tx.insert(moments).values(input).returning();
          if (row) await reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
          return row!;
        }),
      update: async (id, { expectedUpdatedAt, ...patch }, baseOrigin) =>
        db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
          if (patch.contentMd) await assertInlineMediaValidTx(tx, patch.contentMd, baseOrigin);
          const [row] = await tx
            .update(moments)
            .set({
              ...patch,
              updatedAt: sql`greatest(${moments.updatedAt} + interval '1 millisecond', ${new Date().toISOString()}::timestamptz)`,
            })
            .where(
              and(
                eq(moments.id, id),
                expectedUpdatedAt && eq(moments.updatedAt, expectedUpdatedAt),
              ),
            )
            .returning();
          if (
            !row &&
            expectedUpdatedAt &&
            (await tx.select({ id: moments.id }).from(moments).where(eq(moments.id, id)))[0]
          )
            throw new MomentConflictError();
          if (row) await reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
          return row;
        }),
      delete: async (id, baseOrigin) =>
        db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
          const [row] = await tx
            .delete(moments)
            .where(eq(moments.id, id))
            .returning({ id: moments.id });
          if (row) await reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
          return Boolean(row);
        }),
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
        db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
          if (
            input.slug &&
            (
              await tx
                .select({ id: pages.id })
                .from(pages)
                .where(eq(pages.slug, input.slug))
                .limit(1)
            ).length
          )
            throw new PostError("slug_conflict", 409, "Page slug already in use");
          await assertInlineMediaValidTx(tx, input.contentJson, baseOrigin);
          const [row] = await tx.insert(pages).values(input).returning();
          if (row) await reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
          return row!;
        }),
      update: async (id, patch, expectedVersion, baseOrigin) =>
        db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
          if (
            patch.slug &&
            (
              await tx
                .select({ id: pages.id })
                .from(pages)
                .where(and(eq(pages.slug, patch.slug), ne(pages.id, id)))
                .limit(1)
            ).length
          )
            throw new PostError("slug_conflict", 409, "Page slug already in use");
          if (patch.contentJson) await assertInlineMediaValidTx(tx, patch.contentJson, baseOrigin);
          const [row] = await tx
            .update(pages)
            .set({ ...patch, updatedAt: new Date(), version: expectedVersion + 1 })
            .where(and(eq(pages.id, id), eq(pages.version, expectedVersion)))
            .returning();
          if (row) await reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
          return row;
        }),
      delete: async (id, baseOrigin) =>
        db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
          const [row] = await tx.delete(pages).where(eq(pages.id, id)).returning({ id: pages.id });
          if (row) await reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
          return Boolean(row);
        }),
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

      findById: (id) => findPostByIdTx(db, id),
      findBySlug: (slug) => findPostBySlugTx(db, slug),
      findPublishedBySlug: async (slug, now = new Date()) => {
        const [row] = await db
          .select()
          .from(posts)
          .where(and(eq(posts.slug, slug), live(now)))
          .limit(1);
        return row;
      },
      findBySource: async (type, id) => {
        const [row] = await db
          .select()
          .from(posts)
          .where(and(eq(posts.sourceType, type), eq(posts.sourceId, id)))
          .limit(1);
        return row;
      },
      findPublishedSlugsBySource: async (sourceType, sourceIds, now = new Date()) => {
        const result = new Map<string, string>();
        if (!sourceIds.length) return result;
        const rows = await db
          .select({ sourceId: posts.sourceId, slug: posts.slug })
          .from(posts)
          .where(
            and(
              eq(posts.sourceType, sourceType),
              inArray(posts.sourceId, [...new Set(sourceIds)]),
              discoverable(now),
            ),
          );
        for (const row of rows) {
          if (row.sourceId) result.set(row.sourceId, row.slug);
        }
        return result;
      },
      count: async () => {
        const [row] = await db
          .select({ total: count() })
          .from(posts)
          .where(ne(posts.status, "deleted"));
        return Number(row?.total ?? 0);
      },
      getPublishedStats: async (now = new Date()) => {
        const [row] = await db
          .select({
            totalPosts: count(),
            latestPublishedAt: sql<
              Date | string | null
            >`max(coalesce(${posts.publishedAt}, ${posts.createdAt}))`,
          })
          .from(posts)
          .where(discoverable(now));
        const raw = row?.latestPublishedAt;
        return {
          totalPosts: Number(row?.totalPosts ?? 0),
          latestPublishedAt: raw instanceof Date ? raw : raw ? new Date(raw) : null,
        };
      },
      listPublished: (now = new Date()) => listPublishedTx(db, now),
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
              : [desc(posts.pinned), publishedAtDescNullsLast, asc(posts.id)]),
          );
        if (limit !== undefined && offset !== undefined) {
          return base.limit(limit).offset(offset);
        }
        if (limit !== undefined) return base.limit(limit);
        if (offset !== undefined) return base.offset(offset);
        return base;
      },
      findPublishedSummariesByIds: async (ids, now = new Date()) => {
        if (!ids.length) return [];
        const unique = [...new Set(ids)];
        const rows = await db
          .select({ ...postSummaryColumns, contentText: posts.contentText })
          .from(posts)
          .where(and(indexable(now), inArray(posts.id, unique)));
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
          .orderBy(desc(posts.pinned), publishedAtDescNullsLast, asc(posts.id));
      },
      listPublishedSummariesByTag: (tagId, now = new Date()) =>
        db
          .select(postSummaryColumns)
          .from(postTags)
          .innerJoin(posts, eq(posts.id, postTags.postId))
          .where(and(eq(postTags.tagId, tagId), discoverable(now)))
          .orderBy(desc(posts.pinned), publishedAtDescNullsLast, asc(posts.id)),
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
          .orderBy(desc(posts.updatedAt), desc(posts.id));
      },
      listAllActive: () =>
        db
          .select()
          .from(posts)
          .where(ne(posts.status, "deleted"))
          .orderBy(desc(posts.updatedAt), desc(posts.id)),
      findNextScheduledAt: (now = new Date()) => findNextScheduledTx(db, now),
      findNeighbors: async (postId, now = new Date()) => {
        const chronological = await db
          .select({ id: posts.id, slug: posts.slug, title: posts.title })
          .from(posts)
          .where(discoverable(now))
          .orderBy(publishedAtDescNullsLast, desc(posts.id));
        return resolvePostNeighbors(chronological, postId);
      },
      listSearchDocuments: (now = new Date()) =>
        db
          .select({
            id: posts.id,
            title: posts.title,
            excerpt: posts.excerpt,
            contentText: posts.contentText,
          })
          .from(posts)
          .where(indexable(now)),
      create: async (post) => {
        try {
          const [row] = await db.insert(posts).values(post).returning();
          return row!;
        } catch (error) {
          mapSlugError(error);
        }
      },
      updateWithVersion: async (id, version, patch) => {
        const rows = await db
          .update(posts)
          .set({ ...patch, updatedAt: new Date(), version: sql`${posts.version} + 1` })
          .where(and(eq(posts.id, id), eq(posts.version, version)))
          .returning({ id: posts.id });
        return rows.length === 1;
      },
      saveDraft: async (id, snapshot, baseVersion, expectedDraftVersion, expectedVersion) => {
        const conditions = [eq(posts.id, id)];
        if (expectedDraftVersion !== undefined) {
          conditions.push(eq(posts.draftVersion, expectedDraftVersion));
        }
        if (expectedVersion !== undefined) {
          conditions.push(eq(posts.version, expectedVersion));
        }
        const rows = await db
          .update(posts)
          .set({
            draftSnapshotJson: snapshot,
            draftPasswordHash: sql`case when ${posts.draftSnapshotJson} is null then ${posts.passwordHash} else ${posts.draftPasswordHash} end`,
            draftBaseVersion: baseVersion,
            draftVersion: sql`${posts.draftVersion} + 1`,
            draftUpdatedAt: new Date(),
          })
          .where(and(...conditions))
          .returning({ id: posts.id });
        return rows.length === 1;
      },
      incrementViewsBatch: async (deltas) => {
        if (!deltas.size) return;
        await db.transaction(async (tx) => {
          for (const [postId, delta] of deltas) {
            if (delta <= 0) continue;
            await tx
              .update(posts)
              .set({ viewCount: sql`${posts.viewCount} + ${delta}` })
              .where(eq(posts.id, postId));
          }
        });
      },
      setLike: (postId, visitorHash, liked, canRead) =>
        db.transaction(async (tx) => {
          // Serialize concurrent likes on the same post so like_count stays exact.
          const [post] = await tx.select().from(posts).where(eq(posts.id, postId)).for("update");
          if (!post || !(canRead?.(post) ?? resolveAccess(post).kind === "readable")) return null;
          if (liked) {
            await tx.insert(postLikes).values({ postId, visitorHash }).onConflictDoNothing();
          } else {
            await tx
              .delete(postLikes)
              .where(and(eq(postLikes.postId, postId), eq(postLikes.visitorHash, visitorHash)));
          }
          const [row] = await tx
            .select({ total: count() })
            .from(postLikes)
            .where(eq(postLikes.postId, postId));
          const total = Number(row?.total ?? 0);
          await tx.update(posts).set({ likeCount: total }).where(eq(posts.id, postId));
          return { liked, likeCount: total };
        }),
      hasLiked: async (postId, visitorHash) => {
        const [row] = await db
          .select({ postId: postLikes.postId })
          .from(postLikes)
          .where(and(eq(postLikes.postId, postId), eq(postLikes.visitorHash, visitorHash)))
          .limit(1);
        return Boolean(row);
      },
      replaceReferences: async (id, targets) => {
        await db.transaction(async (tx) => {
          await tx.delete(postReferences).where(eq(postReferences.sourcePostId, id));
          if (targets.length) {
            await tx
              .insert(postReferences)
              .values(targets.map((target) => ({ ...target, sourcePostId: id })))
              .onConflictDoNothing();
          }
        });
      },
      listReferencingPosts: (sourceType, sourceId) =>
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
          ),
      createAtomic: (params: CreatePostAtomicInput): Promise<CreatePostAtomicResult> =>
        db.transaction(async (tx) => {
          const now = params.now ?? new Date();
          if (params.idempotency) {
            await tx.execute(
              sql`SELECT pg_advisory_xact_lock(hashtextextended(${params.idempotency.scopeKey}, 0))`,
            );
            const existing = await lookupIdempotentCreateTx(tx, params.idempotency, now);
            if (existing) return existing;
          }
          const slug = await resolveSlugTx(tx, params.input.slug);
          // Lock order: idempotency -> sequence (7015201) -> media (7015202) -> row updates.
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
          const coverMediaId = await assertCoverValidTx(tx, params.input.coverMediaId);
          await assertInlineMediaValidTx(tx, params.contentJson, params.baseOrigin);
          const categoryId = await assertCategoryValidTx(tx, params.input.categoryId);
          const tagIds = await resolveAndValidateTagIdsTx(
            tx,
            params.input.tagIds,
            params.input.tags,
            [],
          );

          if (params.input.status === "published" && params.rendered) {
            const publishedAt = params.input.publishedAt ? new Date(params.input.publishedAt) : now;
            const excerpt = params.input.excerpt.trim() || autoExcerpt(params.rendered.text);
            let post: Post;
            try {
              const [inserted] = await tx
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
                .returning();
              post = inserted!;
            } catch (error) {
              mapSlugError(error);
            }
            await setPostTagsTx(tx, post.id, tagIds);
            await syncReferencesTx(tx, post.id, params.contentJson);
            await enqueueSearchTx(tx, post.id);
            await reconcileMediaVisibilityTx(tx, now, params.baseOrigin);
            if (params.idempotency) {
              await setIdempotencyTx(tx, {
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
              post: (await findPostByIdTx(tx, post.id))!,
              initialVersion: post.version,
              initialDraftVersion: post.draftVersion,
              nextScheduledAt: await findNextScheduledTx(tx, now),
            };
          }

          const stats = params.draftStats ?? countWords(plainText(params.contentJson));
          let post: Post;
          try {
            const [inserted] = await tx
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
              .returning();
            post = inserted!;
          } catch (error) {
            mapSlugError(error);
          }
          await setPostTagsTx(tx, post.id, tagIds);
          if (params.idempotency) {
            await setIdempotencyTx(tx, {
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
            post: (await findPostByIdTx(tx, post.id))!,
            initialVersion: post.version,
            initialDraftVersion: post.draftVersion,
          };
        }),
      saveDraftAtomic: ({
        id,
        input,
        baseOrigin,
        passwordHash,
      }: SaveDraftAtomicInput): Promise<Post> =>
        db.transaction(async (tx) => {
          // Acquire media visibility lock before reading post so a concurrent publish/withdraw cannot race our branch decision.
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
          const post = await findPostByIdTx(tx, id);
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
            const updated = await setPinnedWithVersionTx(
              tx,
              post.id,
              expectedVersion,
              input.pinned!,
              post.draftVersion,
            );
            if (!updated) {
              const latest = await findPostByIdTx(tx, id);
              throwPostConcurrencyError(
                latest,
                latest !== undefined && latest.version !== expectedVersion,
              );
            }
            return (await findPostByIdTx(tx, id))!;
          }

          assertPostVersions(post, {
            expectedVersion: input.expectedVersion,
            expectedDraftVersion: input.expectedDraftVersion,
          });

          const existingLiveTagIds = await getPostTagIdsTx(tx, post.id);

          if (post.status === "published") {
            const prev = post.draftSnapshotJson;
            const nextCoverId =
              input.coverMediaId !== undefined
                ? await assertCoverValidTx(tx, input.coverMediaId)
                : prev
                  ? prev.coverMediaId
                  : post.coverMediaId;
            const nextCategoryId =
              input.categoryId !== undefined
                ? await assertCategoryValidTx(tx, input.categoryId)
                : prev
                  ? prev.categoryId
                  : post.categoryId;
            const nextDoc = input.contentJson ?? prev?.contentJson ?? post.contentJson;
            await assertInlineMediaValidTx(tx, nextDoc, baseOrigin);
            const nextTagIds = await resolveAndValidateTagIdsTx(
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

            const saved = await tx
              .update(posts)
              .set({
                draftSnapshotJson: snapshot,
                draftPasswordHash: protection.passwordHash,
                draftBaseVersion: post.draftBaseVersion ?? post.version,
                draftVersion: sql`${posts.draftVersion} + 1`,
                draftUpdatedAt: new Date(),
              })
              .where(
                and(
                  eq(posts.id, post.id),
                  eq(posts.status, post.status),
                  eq(posts.version, post.version),
                  eq(posts.draftVersion, post.draftVersion),
                ),
              )
              .returning({ id: posts.id });
            if (saved.length !== 1) {
              const latest = await findPostByIdTx(tx, id);
              throwPostConcurrencyError(
                latest,
                latest !== undefined &&
                  (latest.version !== post.version || latest.status !== post.status),
              );
            }
            return (await findPostByIdTx(tx, id))!;
          }

          const nextTitle = input.title ?? post.title;
          const trimmedDraftSlug = input.slug?.trim();
          const nextSlug =
            trimmedDraftSlug && trimmedDraftSlug.toLowerCase() !== post.slug
              ? await resolveSlugTx(tx, trimmedDraftSlug, post.id)
              : post.slug;
          const nextCoverId =
            input.coverMediaId !== undefined
              ? await assertCoverValidTx(tx, input.coverMediaId)
              : post.coverMediaId;
          const nextCategoryId =
            input.categoryId !== undefined
              ? await assertCategoryValidTx(tx, input.categoryId)
              : post.categoryId;
          const nextDoc = input.contentJson ?? post.contentJson;
          await assertInlineMediaValidTx(tx, nextDoc, baseOrigin);
          const stats = countWords(plainText(nextDoc));
          const nextTagIds = await resolveAndValidateTagIdsTx(
            tx,
            input.tagIds,
            input.tags,
            existingLiveTagIds,
          );

          const now = new Date();
          let savedRows: { id: string }[];
          try {
            savedRows = await tx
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
              .where(
                and(
                  eq(posts.id, post.id),
                  eq(posts.status, post.status),
                  eq(posts.version, post.version),
                  eq(posts.draftVersion, post.draftVersion),
                ),
              )
              .returning({ id: posts.id });
          } catch (error) {
            mapSlugError(error);
          }
          if (savedRows.length !== 1) {
            const latest = await findPostByIdTx(tx, id);
            throwPostConcurrencyError(
              latest,
              latest !== undefined &&
                (latest.version !== post.version || latest.status !== post.status),
            );
          }
          await setPostTagsTx(tx, post.id, nextTagIds);
          return (await findPostByIdTx(tx, id))!;
        }),
      publishAtomic: (params: PublishPostAtomicInput) =>
        db.transaction(async (tx) => {
          const post = await findPostByIdTx(tx, params.id);
          if (!post || post.status === "deleted") {
            throw new PostError("not_found", 404, "Post not found");
          }
          assertPostVersions(post, {
            expectedVersion: params.expectedVersion,
            expectedDraftVersion: params.expectedDraftVersion,
          });

          const now = params.now ?? new Date();
          const snap = post.draftSnapshotJson;
          const slug = await resolveSlugTx(tx, params.candidateRawSlug, post.id);
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
          const coverMediaId = await assertCoverValidTx(tx, params.candidateCoverId);
          await assertInlineMediaValidTx(tx, params.candidateDoc, params.baseOrigin);
          const categoryId = await assertCategoryValidTx(tx, params.candidateCategoryId);
          const liveTagIds = await getPostTagIdsTx(tx, post.id);
          const tagIds = await resolveAndValidateTagIdsTx(
            tx,
            params.tagIds,
            params.tags,
            snap ? snap.tagIds : liveTagIds,
          );

          const publishedAt = resolvePublishDate(post, params.candidatePublishedAt, now);

          const excerpt = params.candidateExcerptRaw || autoExcerpt(params.rendered.text);
          let updatedRows: { id: string }[];
          try {
            updatedRows = await tx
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
              .returning({ id: posts.id });
          } catch (error) {
            mapSlugError(error);
          }

          if (updatedRows.length !== 1) {
            const latest = await findPostByIdTx(tx, params.id);
            throwPostConcurrencyError(
              latest,
              latest !== undefined && latest.version !== params.expectedVersion,
            );
          }

          await setPostTagsTx(tx, post.id, tagIds);
          await syncReferencesTx(tx, post.id, params.candidateDoc);
          await enqueueSearchTx(tx, post.id);
          await reconcileMediaVisibilityTx(tx, now, params.baseOrigin);

          return {
            post: (await findPostByIdTx(tx, params.id))!,
            nextScheduledAt: await findNextScheduledTx(tx, now),
          };
        }),
      withdrawAtomic: (id, input = {}, baseOrigin) =>
        db.transaction(async (tx) => {
          const now = new Date();
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
          const [post] = await tx.select().from(posts).where(eq(posts.id, id)).for("update");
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
              const existing = await findPostBySlugTx(tx, parsedSnapSlug.data);
              if (!existing || existing.id === post.id) nextSlug = parsedSnapSlug.data;
            }
          }
          const nextDoc = snap?.contentJson ?? post.contentJson;
          const stats = countWords(plainText(nextDoc));
          const candidateCoverId = snap ? snap.coverMediaId : post.coverMediaId;
          let survivingCoverId: string | null = null;
          if (candidateCoverId) {
            const [item] = await tx
              .select({ id: media.id, status: media.status })
              .from(media)
              .where(eq(media.id, candidateCoverId))
              .limit(1);
            if (item?.status === "ready") survivingCoverId = item.id;
          }
          const candidateCategoryId = snap ? snap.categoryId : post.categoryId;
          let survivingCategoryId: string | null = null;
          if (candidateCategoryId) {
            const [cat] = await tx
              .select({ id: categories.id })
              .from(categories)
              .where(eq(categories.id, candidateCategoryId))
              .limit(1);
            if (cat) survivingCategoryId = cat.id;
          }

          let updatedRows: { id: string }[];
          try {
            updatedRows = await tx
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
              .where(
                and(
                  eq(posts.id, post.id),
                  eq(posts.version, post.version),
                  eq(posts.draftVersion, post.draftVersion),
                ),
              )
              .returning({ id: posts.id });
          } catch (error) {
            mapSlugError(error);
          }
          if (updatedRows.length !== 1) {
            const latest = await findPostByIdTx(tx, id);
            const isDraftMismatch =
              latest !== undefined && latest.draftVersion !== post.draftVersion;
            throw new PostError(
              isDraftMismatch ? "draft_conflict" : "version_conflict",
              409,
              isDraftMismatch
                ? "Draft was modified concurrently"
                : "Post was modified concurrently",
            );
          }
          if (snap) {
            const survivingTagIds = await findExistingTagIdsTx(tx, snap.tagIds);
            await setPostTagsTx(tx, post.id, survivingTagIds);
          }
          await enqueueSearchTx(tx, post.id);
          await reconcileMediaVisibilityTx(tx, now, baseOrigin);
          return {
            post: (await findPostByIdTx(tx, id))!,
            nextScheduledAt: await findNextScheduledTx(tx, now),
          };
        }),
      discardDraftAtomic: (id, input, baseOrigin) =>
        db.transaction(async (tx) => {
          const now = new Date();
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
          const post = await findPostByIdTx(tx, id);
          if (!post || post.status === "deleted") {
            throw new PostError("not_found", 404, "Post not found");
          }
          assertPostVersions(post, input, true);

          if (post.status === "draft") {
            const deleted = await tx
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
              .returning({ id: posts.id });
            if (deleted.length !== 1) {
              throw new PostError("version_conflict", 409, "Post was modified concurrently");
            }
            await reconcileMediaVisibilityTx(tx, now, baseOrigin);
            return { deleted: true as const, nextScheduledAt: await findNextScheduledTx(tx, now) };
          }

          if (post.status === "published") {
            const cleared = await tx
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
              .returning({ id: posts.id });
            if (cleared.length !== 1) {
              throw new PostError("draft_conflict", 409, "Draft was modified concurrently");
            }
            await reconcileMediaVisibilityTx(tx, now, baseOrigin);
            return {
              deleted: false as const,
              post: (await findPostByIdTx(tx, id))!,
              nextScheduledAt: await findNextScheduledTx(tx, now),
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
        }),
      deleteAtomic: (id, baseOrigin) =>
        db.transaction(async (tx) => {
          const now = new Date();
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
          const rows = await tx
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
            .returning({ id: posts.id });
          const deleted = rows.length === 1;
          if (deleted) {
            await enqueueSearchTx(tx, id);
            await reconcileMediaVisibilityTx(tx, now, baseOrigin);
          }
          return { deleted, nextScheduledAt: await findNextScheduledTx(tx, now) };
        }),
      reconcileScheduledAtomic: ({ now, dueSince, baseOrigin }) =>
        db.transaction(async (tx) => {
          await reconcileMediaVisibilityTx(tx, now, baseOrigin);
          const newlyLive = dueSince
            ? await tx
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
            : [];
          for (const doc of newlyLive) await enqueueSearchTx(tx, doc.id);
          return { newlyLive, nextScheduledAt: await findNextScheduledTx(tx, now) };
        }),
    },
    media: {
      findById: async (id) => {
        const [row] = await db.select().from(media).where(eq(media.id, id)).limit(1);
        return row;
      },
      findByIds: async (ids) => {
        const result = new Map<string, Media>();
        if (!ids.length) return result;
        const rows = await db
          .select()
          .from(media)
          .where(inArray(media.id, [...new Set(ids)]));
        for (const row of rows) result.set(row.id, row);
        return result;
      },
      findBySha256,
      findReadyByHashes: async (hashes) =>
        hashes.length
          ? db
              .select()
              .from(media)
              .where(and(eq(media.status, "ready"), inArray(media.sha256, hashes)))
          : [],
      listReady: () =>
        db
          .select()
          .from(media)
          .where(eq(media.status, "ready"))
          .orderBy(desc(media.createdAt), desc(media.id)),
      claimPending: async (row) => {
        const [inserted] = await db
          .insert(media)
          .values(row)
          .onConflictDoNothing({ target: media.sha256 })
          .returning();
        return inserted ?? (await findBySha256(row.sha256))!;
      },
      markReady: async (id) => {
        const [row] = await db
          .update(media)
          .set({ status: "ready" })
          .where(and(eq(media.id, id), eq(media.status, "pending")))
          .returning();
        return row;
      },
      markDeleting: async (id) => {
        const rows = await db
          .update(media)
          .set({ status: "deleting", visibility: "private" })
          .where(eq(media.id, id))
          .returning({ id: media.id });
        return rows.length === 1;
      },
      markDeletingIfUnusedAtomic: (id, baseOrigin) =>
        db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
          const [existing] = await tx.select().from(media).where(eq(media.id, id)).limit(1);
          if (!existing) return null;
          if (existing.status !== "deleting") {
            if ((await collectOtherMediaTx(tx, false, baseOrigin)).has(id))
              throw new MediaConflictError(
                "media_in_use",
                409,
                "Media is referenced by a page or moment",
              );
            const activePosts = await tx
              .select({
                coverMediaId: posts.coverMediaId,
                contentJson: posts.contentJson,
                draftSnapshotJson: posts.draftSnapshotJson,
              })
              .from(posts)
              .where(ne(posts.status, "deleted"));
            for (const post of activePosts) {
              if (isMediaReferencedByPost(post, id, baseOrigin)) {
                throw new MediaConflictError(
                  "media_in_use",
                  409,
                  "This media is referenced by a post or draft and cannot be deleted",
                );
              }
            }
            await tx
              .update(media)
              .set({ status: "deleting", visibility: "private" })
              .where(eq(media.id, id));
          }
          return existing;
        }),
      deleteById: async (id) => {
        const rows = await db.delete(media).where(eq(media.id, id)).returning({ id: media.id });
        return rows.length === 1;
      },
    },
    settings: {
      getAll: () => getAllSettingsTx(db),
      get: async (key) => {
        const [row] = await db
          .select({ valueJson: siteSettings.valueJson })
          .from(siteSettings)
          .where(eq(siteSettings.key, key))
          .limit(1);
        return row?.valueJson;
      },
      setMany: async (values) => {
        await db.transaction((tx) => writeSettingsTx(tx, values));
      },
      seedIfEmpty: async (values) => {
        await db.transaction(async (tx) => {
          const [existing] = await tx
            .select({ key: siteSettings.key })
            .from(siteSettings)
            .where(sql`left(${siteSettings.key}, 2) <> '__'`)
            .limit(1);
          if (!existing) {
            await writeSettingsTx(tx, values);
          }
        });
      },
    },
    taxonomy: {
      listCategories: () =>
        db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name)),
      listTags: () => db.select().from(tags).orderBy(asc(tags.name)),
      findCategoryById: async (id) => {
        const [row] = await db.select().from(categories).where(eq(categories.id, id)).limit(1);
        return row;
      },
      findCategoryBySlug: async (slug) => {
        const [row] = await db.select().from(categories).where(eq(categories.slug, slug)).limit(1);
        return row;
      },
      findTagById: async (id) => {
        const [row] = await db.select().from(tags).where(eq(tags.id, id)).limit(1);
        return row;
      },
      findTagBySlug: async (slug) => {
        const [row] = await db.select().from(tags).where(eq(tags.slug, slug)).limit(1);
        return row;
      },
      listCategoriesWithCounts: async ({ publishedOnly = false, now = new Date() } = {}) => {
        const postCondition = publishedOnly ? discoverable(now) : ne(posts.status, "deleted");
        const [allCategories, counts] = await Promise.all([
          db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name)),
          db
            .select({ categoryId: posts.categoryId, total: count() })
            .from(posts)
            .where(postCondition)
            .groupBy(posts.categoryId),
        ]);
        const countMap = new Map<string, number>();
        for (const row of counts) {
          if (row.categoryId) countMap.set(row.categoryId, Number(row.total));
        }
        return enrichCategoryTree(allCategories, countMap).flat;
      },
      listTagsWithCounts: async ({ publishedOnly = false, now = new Date() } = {}) => {
        const postCondition = publishedOnly ? discoverable(now) : ne(posts.status, "deleted");
        const [allTags, counts] = await Promise.all([
          db.select().from(tags).orderBy(asc(tags.name)),
          db
            .select({ tagId: postTags.tagId, total: count() })
            .from(postTags)
            .innerJoin(posts, eq(posts.id, postTags.postId))
            .where(postCondition)
            .groupBy(postTags.tagId),
        ]);
        const countMap = new Map(counts.map((row) => [row.tagId, Number(row.total)]));
        return allTags.map((tag) => ({ ...tag, postCount: countMap.get(tag.id) ?? 0 }));
      },
      createCategory: ({ name, slug, parentId = null, description = "", sortOrder = 0 }) =>
        db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_TAXONOMY})`);
          const all = await tx.select().from(categories);
          const targetParentId = parentId ?? null;
          validateCategoryParent(all, null, targetParentId);
          const targetSlug = slug ?? slugifyTaxonomy(name);
          if (all.some((cat) => cat.slug === targetSlug)) {
            throw new TaxonomyError("category_exists", 409, "Category already exists");
          }
          const [row] = await tx
            .insert(categories)
            .values({ name, slug: targetSlug, parentId: targetParentId, description, sortOrder })
            .returning();
          return row!;
        }),
      updateCategory: (id, input) =>
        db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_TAXONOMY})`);
          const all = await tx.select().from(categories);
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
          const [row] = await tx
            .update(categories)
            .set({
              name: input.name ?? current.name,
              slug: nextSlug,
              parentId: nextParentId,
              description: input.description ?? current.description,
              sortOrder: input.sortOrder ?? current.sortOrder,
            })
            .where(eq(categories.id, id))
            .returning();
          return row;
        }),
      deleteCategory: (id) =>
        db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_TAXONOMY})`);
          const rows = await tx
            .delete(categories)
            .where(eq(categories.id, id))
            .returning({ id: categories.id });
          return rows.length === 1;
        }),
      createTag: async ({ name, slug }) => {
        const targetSlug = slug ?? slugifyTaxonomy(name);
        try {
          const [row] = await db.insert(tags).values({ name, slug: targetSlug }).returning();
          return row!;
        } catch (error) {
          if (isPgUniqueViolation(error, "slug")) {
            throw new TaxonomyError("tag_exists", 409, "Tag already exists");
          }
          throw error;
        }
      },
      updateTag: (id, input) =>
        db.transaction(async (tx) => {
          const [current] = await tx.select().from(tags).where(eq(tags.id, id)).limit(1);
          if (!current) return undefined;
          const nextSlug = input.slug !== undefined ? input.slug : current.slug;
          try {
            const [row] = await tx
              .update(tags)
              .set({
                name: input.name ?? current.name,
                slug: nextSlug,
              })
              .where(eq(tags.id, id))
              .returning();
            return row;
          } catch (error) {
            if (isPgUniqueViolation(error, "slug")) {
              throw new TaxonomyError("tag_exists", 409, "Tag slug already exists");
            }
            throw error;
          }
        }),
      deleteTag: async (id) => {
        const rows = await db.delete(tags).where(eq(tags.id, id)).returning({ id: tags.id });
        return rows.length === 1;
      },
      ensureCategory: async (name, slug = slugifyTaxonomy(name)) => {
        const [inserted] = await db
          .insert(categories)
          .values({ name, slug })
          .onConflictDoNothing()
          .returning();
        if (inserted) return inserted;
        const [existing] = await db
          .select()
          .from(categories)
          .where(eq(categories.slug, slug))
          .limit(1);
        return existing!;
      },
      ensureTags: (names) => db.transaction((tx) => ensureTagsTx(tx, names)),
      getPostTags: (postId) =>
        db
          .select(getTableColumns(tags))
          .from(postTags)
          .innerJoin(tags, eq(tags.id, postTags.tagId))
          .where(eq(postTags.postId, postId))
          .orderBy(asc(tags.name)),
      getTagsForPosts: async (postIds) => {
        const result = new Map<string, Tag[]>();
        if (!postIds.length) return result;
        const rows = await db
          .select({ postId: postTags.postId, tag: getTableColumns(tags) })
          .from(postTags)
          .innerJoin(tags, eq(tags.id, postTags.tagId))
          .where(inArray(postTags.postId, [...new Set(postIds)]))
          .orderBy(asc(tags.name));
        for (const row of rows) {
          const list = result.get(row.postId) ?? [];
          list.push(row.tag);
          result.set(row.postId!, list);
        }
        return result;
      },
      setPostTags: async (postId, tagIds) => {
        await db.transaction((tx) => setPostTagsTx(tx, postId, tagIds));
      },
    },
    comments: {
      findById: async (id) => {
        const [row] = await db.select().from(comments).where(eq(comments.id, id)).limit(1);
        return row;
      },
      create: async (row) => {
        const [inserted] = await db.insert(comments).values(row).returning();
        return inserted!;
      },
      createAtomic: (params: CreateCommentAtomicInput): Promise<CreateCommentAtomicResult> =>
        db.transaction(async (tx) => {
          const { now, data } = params;
          if (params.idempotency) {
            await tx.execute(
              sql`SELECT pg_advisory_xact_lock(hashtextextended(${params.idempotency.scopeKey}, 0))`,
            );
          }
          const isAdmin = Boolean(params.adminUser);
          const { target } = params;
          const column = target.kind === "post" ? "postId" : "pageId";
          await assertCommentableTx(tx, target, now, isAdmin, params.canReadPost);
          const cfg = params.resolveSettings(await getAllSettingsTx(tx)).comments;
          if (params.idempotency) {
            const record = await getIdempotencyTx(tx, params.idempotency.scopeKey, now);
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
                ? (await tx.select().from(comments).where(eq(comments.id, commentId)).limit(1))[0]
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
                ? (
                    await tx
                      .select()
                      .from(comments)
                      .where(eq(comments.id, existing.replyToId))
                      .limit(1)
                  )[0]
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
            const [parent] = await tx
              .select()
              .from(comments)
              .where(eq(comments.id, targetParentId))
              .limit(1);
            const root = parent?.rootId
              ? (
                  await tx
                    .select()
                    .from(comments)
                    .where(eq(comments.id, parent.rootId))
                    .for("share")
                )[0]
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
            const [approvedRow] = await tx
              .select({ id: comments.id })
              .from(comments)
              .where(
                and(
                  eq(comments.visitorTokenHash, params.visitorTokenHash),
                  eq(comments.status, "approved"),
                ),
              )
              .limit(1);
            status = approvedRow ? "approved" : "pending";
          }

          const [inserted] = await tx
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
            .returning();

          if (params.idempotency) {
            await setIdempotencyTx(tx, {
              scopeKey: params.idempotency.scopeKey,
              requestHash: params.idempotency.requestHash,
              statusCode: 201,
              responseJson: { commentId: inserted!.id },
              expiresAt: new Date(now.getTime() + 86_400_000),
            });
          }

          return {
            comment: inserted!,
            replyToAuthorName,
            gravatarEnabled: cfg.gravatarEnabled,
            replayed: false,
          };
        }),
      listApproved: (target) =>
        db
          .select()
          .from(comments)
          .where(
            and(
              eq(target.kind === "post" ? comments.postId : comments.pageId, target.id),
              eq(comments.status, "approved"),
            ),
          )
          .orderBy(asc(comments.createdAt), asc(comments.id)),
      listPendingByVisitor: (target, visitorTokenHash) =>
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
          .orderBy(asc(comments.createdAt), asc(comments.id)),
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
          .orderBy(desc(comments.createdAt), desc(comments.id));
      },
      listAllActive: () =>
        db
          .select()
          .from(comments)
          .where(ne(comments.status, "deleted"))
          .orderBy(desc(comments.createdAt), desc(comments.id)),
      countByStatus: async () =>
        mapCommentStatusCounts(
          await db
            .select({ status: comments.status, total: count() })
            .from(comments)
            .where(ne(comments.status, "deleted"))
            .groupBy(comments.status),
        ),
      getPublicApprovedStats: async (now = new Date()) => {
        const [row] = await db
          .select({
            totalComments: count(),
            latestCommentAt: sql<Date | string | null>`max(${comments.createdAt})`,
          })
          .from(comments)
          .leftJoin(posts, eq(comments.postId, posts.id))
          .leftJoin(pages, eq(comments.pageId, pages.id))
          .where(
            and(eq(comments.status, "approved"), or(indexable(now), eq(pages.status, "published"))),
          );
        const raw = row?.latestCommentAt;
        return {
          totalComments: Number(row?.totalComments ?? 0),
          latestCommentAt: raw instanceof Date ? raw : raw ? new Date(raw) : null,
        };
      },
      countApprovedForPosts: async (postIds) => {
        const result = new Map<string, number>();
        if (!postIds.length) return result;
        const rows = await db
          .select({ postId: comments.postId, total: count() })
          .from(comments)
          .where(and(eq(comments.status, "approved"), inArray(comments.postId, [...postIds])))
          .groupBy(comments.postId);
        for (const row of rows) result.set(row.postId!, Number(row.total));
        return result;
      },
      updateStatus: async (id, status) => {
        const [row] = await db
          .update(comments)
          .set({ status, updatedAt: new Date() })
          .where(eq(comments.id, id))
          .returning();
        return row;
      },
      replyAsAuthor: (parentId, reply) =>
        db.transaction(
          async (tx): Promise<{ reply: Comment; parentApproved: boolean } | undefined> => {
            const [parent] = await tx
              .select()
              .from(comments)
              .where(eq(comments.id, parentId))
              .for("update");
            if (!parent || parent.status === "deleted") return undefined;
            await assertCommentableTx(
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
              await tx
                .update(comments)
                .set({ status: "approved", updatedAt: new Date() })
                .where(eq(comments.id, parent.id));
              parentApproved = true;
            }
            const [inserted] = await tx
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
              .returning();
            return { reply: inserted!, parentApproved };
          },
        ),
    },
    idempotency: {
      get: (scopeKey, now = new Date()) => getIdempotencyTx(db, scopeKey, now),
      set: (record) => setIdempotencyTx(db, record),
    },
    admins: {
      setupRequired: async () => {
        const [row] = await db.select({ id: users.id }).from(users).limit(1);
        return !row;
      },
      findById: async (id) => {
        const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
        return row;
      },
      findPrimaryAdmin: async () => {
        const [row] = await db.select().from(users).where(eq(users.role, "admin")).limit(1);
        return row;
      },
      claim: (user, passwordHash, initialSettings) =>
        db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_ADMIN_CLAIM})`);
          const [existing] = await tx.select({ id: users.id }).from(users).limit(1);
          if (existing) {
            throw new Error("Setup is closed");
          }
          if (initialSettings && Object.keys(initialSettings).length > 0) {
            await writeSettingsTx(tx, initialSettings);
          }
          const [created] = await tx
            .insert(users)
            .values({ ...user, emailVerified: true, role: "admin" })
            .returning();
          await tx.insert(accounts).values({
            accountId: created!.id,
            providerId: "credential",
            userId: created!.id,
            password: passwordHash,
          });
          return created!.id;
        }),
      resetAllTwoFactor: () =>
        db.transaction(async (tx) => {
          const deleted = await tx.delete(twoFactors).returning({ id: twoFactors.id });
          const updated = await tx
            .update(users)
            .set({ twoFactorEnabled: false, updatedAt: new Date() })
            .where(eq(users.twoFactorEnabled, true))
            .returning({ id: users.id });
          await tx.delete(sessions);
          await tx
            .delete(verifications)
            .where(
              or(
                like(verifications.identifier, "2fa-%"),
                like(verifications.identifier, "trust-device-%"),
              ),
            );
          return Math.max(deleted.length, updated.length);
        }),
    },
  };
}
