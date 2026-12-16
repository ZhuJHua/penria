import {
  and,
  count,
  desc,
  eq,
  exists,
  getTableColumns,
  gt,
  gte,
  inArray,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { extractReferencedMediaIds, plainText } from "../../../../../shared/editor/schema";
import { type DraftSnapshot, type PostVisibility, slugSchema } from "../../../../../shared/schema";
import { PostError } from "../../../errors";
import { draftProtection, resolveAccess } from "../../../services/post-access";
import {
  assertPostVersions,
  autoExcerpt,
  checkWithdrawVersions,
  countWords,
  escapeLikePattern,
  generateShortId,
  POST_SLUG_SEQ_KEY,
  resolveDraftSnapshotSlug,
  resolveIdempotentPostCreate,
  resolvePostNeighbors,
  resolvePublishDate,
  splitSearchTerms,
  throwPostConcurrencyError,
} from "../../repositories/helpers";
import type {
  AdminPostFilterStatus,
  CreatePostAtomicInput,
  CreatePostAtomicResult,
  Post,
  PostRepository,
  PostSearchSummary,
  PublishedPost,
  PublishPostAtomicInput,
  SaveDraftAtomicInput,
} from "../../repositories/types";
import type { PenriaDatabase } from "../client";
import {
  categories,
  media,
  outboxEvents,
  postLikes,
  posts,
  postTags,
  siteSettings,
  tags,
} from "../schema";
import {
  assertInlineMediaValidTx,
  discoverable,
  ensureTagsTx,
  findExistingTagIdsTx,
  findNextScheduledTx,
  findPostByIdTx,
  findPostBySlugTx,
  getIdempotencyTx,
  getPostTagIdsTx,
  indexable,
  live,
  type RunSqliteTx,
  reconcileMediaVisibilityTx,
  type SqliteExecutor,
  setIdempotencyTx,
  setPostTagsTx,
} from "./shared";

const {
  passwordHash: _passwordHash,
  draftPasswordHash: _draftPasswordHash,
  draftSnapshotJson: _snapshot,
  ...publishedColumns
} = getTableColumns(posts);

const {
  contentJson: _contentJson,
  contentHtml: _contentHtml,
  contentText: _contentText,
  tocJson: _tocJson,
  draftSnapshotJson: _draftSnapshotJson,
  ...adminSummaryBaseColumns
} = getTableColumns(posts);

const adminSummaryColumns = {
  ...adminSummaryBaseColumns,
  hasDraft: sql<boolean>`${posts.draftSnapshotJson} is not null`.mapWith(Boolean),
  draftTitle: sql<string | null>`json_extract(${posts.draftSnapshotJson}, '$.title')`,
  draftSlug: sql<string | null>`json_extract(${posts.draftSnapshotJson}, '$.slug')`,
  draftExcerpt: sql<string | null>`json_extract(${posts.draftSnapshotJson}, '$.excerpt')`,
  draftCategoryId: sql<string | null>`json_extract(${posts.draftSnapshotJson}, '$.categoryId')`,
  draftVisibility: sql<PostVisibility | null>`json_extract(${posts.draftSnapshotJson}, '$.visibility')`,
  draftAllowComments: sql<
    boolean | null
  >`json_extract(${posts.draftSnapshotJson}, '$.allowComments')`.mapWith((v) =>
    v == null ? null : Boolean(v),
  ),
};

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

function buildAdminStatusCondition(status: AdminPostFilterStatus, now: Date) {
  if (status === "published") return live(now);
  if (status === "scheduled") return and(eq(posts.status, "published"), gt(posts.publishedAt, now));
  if (status === "draft") return eq(posts.status, "draft");
  if (status === "archived") return eq(posts.status, "archived");
  return ne(posts.status, "deleted");
}

function listPublishedTx(tx: SqliteExecutor, now: Date): PublishedPost[] {
  return tx
    .select(publishedColumns)
    .from(posts)
    .where(indexable(now))
    .orderBy(desc(posts.pinned), desc(posts.publishedAt), posts.id)
    .all();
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

function enqueueSearchTx(tx: SqliteExecutor, id: string) {
  const post = findPostByIdTx(tx, id)!;
  tx.insert(outboxEvents)
    .values({ eventType: "post.synced", postId: id, postVersion: post.version, payloadJson: {} })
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

export function createSqlitePostRepository(db: PenriaDatabase, runTx: RunSqliteTx): PostRepository {
  return {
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
          row.coverMediaId === id || extractReferencedMediaIds(row.contentJson, baseOrigin).has(id),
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
      if (offset !== undefined) return base.limit(-1).offset(offset).all();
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
    listAdmin: async ({ status = "all", now = new Date() } = {}) =>
      db
        .select()
        .from(posts)
        .where(buildAdminStatusCondition(status, now))
        .orderBy(desc(posts.updatedAt), desc(posts.id))
        .all(),
    listAdminSummaries: async ({
      status = "all",
      categoryIds,
      tagId,
      visibility,
      search,
      limit,
      offset,
      now = new Date(),
    } = {}) => {
      if (categoryIds !== undefined && categoryIds.length === 0) {
        return { rows: [], total: 0 };
      }
      const conditions = [buildAdminStatusCondition(status, now)];
      if (categoryIds?.length) {
        conditions.push(inArray(posts.categoryId, [...new Set(categoryIds)]));
      }
      if (tagId) {
        conditions.push(
          exists(
            db
              .select({ _: sql`1` })
              .from(postTags)
              .where(and(eq(postTags.postId, posts.id), eq(postTags.tagId, tagId))),
          ),
        );
      }
      if (visibility) {
        conditions.push(eq(posts.visibility, visibility));
      }
      for (const term of splitSearchTerms(search)) {
        const pattern = `%${escapeLikePattern(term)}%`;
        conditions.push(
          or(
            sql`lower(${posts.title}) like ${pattern} escape '\\'`,
            sql`lower(${posts.slug}) like ${pattern} escape '\\'`,
            sql`lower(${posts.excerpt}) like ${pattern} escape '\\'`,
            sql`lower(coalesce(json_extract(${posts.draftSnapshotJson}, '$.title'), '')) like ${pattern} escape '\\'`,
            sql`lower(coalesce(json_extract(${posts.draftSnapshotJson}, '$.slug'), '')) like ${pattern} escape '\\'`,
            exists(
              db
                .select({ _: sql`1` })
                .from(categories)
                .where(
                  and(
                    eq(
                      categories.id,
                      sql`case when ${posts.draftSnapshotJson} is not null then json_extract(${posts.draftSnapshotJson}, '$.categoryId') else ${posts.categoryId} end`,
                    ),
                    sql`lower(${categories.name}) like ${pattern} escape '\\'`,
                  ),
                ),
            ),
            exists(
              db
                .select({ _: sql`1` })
                .from(postTags)
                .innerJoin(tags, eq(tags.id, postTags.tagId))
                .where(
                  and(
                    eq(postTags.postId, posts.id),
                    sql`lower(${tags.name}) like ${pattern} escape '\\'`,
                  ),
                ),
            ),
          )!,
        );
      }
      const whereClause = and(...conditions);
      const total = db.select({ total: count() }).from(posts).where(whereClause).get()!.total;
      const base = db
        .select(adminSummaryColumns)
        .from(posts)
        .where(whereClause)
        .orderBy(desc(posts.updatedAt), desc(posts.id));
      const rows =
        limit !== undefined && offset !== undefined
          ? base.limit(limit).offset(offset).all()
          : limit !== undefined
            ? base.limit(limit).all()
            : offset !== undefined
              ? base.limit(-1).offset(offset).all()
              : base.all();
      return { rows, total };
    },
    countAdminByStatus: async (now = new Date()) => {
      const row = db
        .select({
          all: count(),
          published: sql<number>`coalesce(sum(case when ${buildAdminStatusCondition("published", now)} then 1 else 0 end), 0)`,
          scheduled: sql<number>`coalesce(sum(case when ${buildAdminStatusCondition("scheduled", now)} then 1 else 0 end), 0)`,
          draft: sql<number>`coalesce(sum(case when ${buildAdminStatusCondition("draft", now)} then 1 else 0 end), 0)`,
          archived: sql<number>`coalesce(sum(case when ${buildAdminStatusCondition("archived", now)} then 1 else 0 end), 0)`,
        })
        .from(posts)
        .where(ne(posts.status, "deleted"))
        .get();
      return {
        all: Number(row?.all ?? 0),
        published: Number(row?.published ?? 0),
        draft: Number(row?.draft ?? 0),
        scheduled: Number(row?.scheduled ?? 0),
        archived: Number(row?.archived ?? 0),
      };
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

        throw new PostError("version_conflict", 409, "Cannot discard draft for this post status", {
          currentStatus: post.status,
          currentVersion: post.version,
          currentDraftVersion: post.draftVersion,
        });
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
                and(indexable(now), gte(posts.publishedAt, dueSince), lte(posts.publishedAt, now)),
              )
              .all()
          : [];
        for (const doc of newlyLive) enqueueSearchTx(tx, doc.id);
        return { newlyLive, nextScheduledAt: findNextScheduledTx(tx, now) };
      }, "immediate"),
  };
}
