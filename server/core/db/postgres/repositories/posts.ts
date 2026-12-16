import {
  and,
  asc,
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
import type { PenriaPostgresDatabase } from "../client";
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
  LOCK_MEDIA_VISIBILITY,
  LOCK_POST_SEQ,
  live,
  mapSlugError,
  type PgExecutor,
  reconcileMediaVisibilityTx,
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
  draftTitle: sql<string | null>`${posts.draftSnapshotJson}->>'title'`,
  draftSlug: sql<string | null>`${posts.draftSnapshotJson}->>'slug'`,
  draftExcerpt: sql<string | null>`${posts.draftSnapshotJson}->>'excerpt'`,
  draftCategoryId: sql<string | null>`${posts.draftSnapshotJson}->>'categoryId'`,
  draftVisibility: sql<PostVisibility | null>`${posts.draftSnapshotJson}->>'visibility'`,
  draftAllowComments: sql<boolean | null>`(${posts.draftSnapshotJson}->>'allowComments')::boolean`,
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

const publishedAtDescNullsLast = sql`${posts.publishedAt} DESC NULLS LAST`;

function buildAdminStatusCondition(status: AdminPostFilterStatus, now: Date) {
  if (status === "published") return live(now);
  if (status === "scheduled") return and(eq(posts.status, "published"), gt(posts.publishedAt, now));
  if (status === "draft") return eq(posts.status, "draft");
  if (status === "archived") return eq(posts.status, "archived");
  return ne(posts.status, "deleted");
}

async function listPublishedTx(tx: PgExecutor, now: Date): Promise<PublishedPost[]> {
  return tx
    .select(publishedColumns)
    .from(posts)
    .where(indexable(now))
    .orderBy(desc(posts.pinned), publishedAtDescNullsLast, asc(posts.id));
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

async function enqueueSearchTx(tx: PgExecutor, id: string) {
  const post = await findPostByIdTx(tx, id);
  await tx
    .insert(outboxEvents)
    .values({ eventType: "post.synced", postId: id, postVersion: post!.version, payloadJson: {} });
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

export function createPostgresPostRepository(db: PenriaPostgresDatabase): PostRepository {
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
    listAdmin: async ({ status = "all", now = new Date() } = {}) =>
      db
        .select()
        .from(posts)
        .where(buildAdminStatusCondition(status, now))
        .orderBy(desc(posts.updatedAt), desc(posts.id)),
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
            sql`lower(coalesce(${posts.draftSnapshotJson}->>'title', '')) like ${pattern} escape '\\'`,
            sql`lower(coalesce(${posts.draftSnapshotJson}->>'slug', '')) like ${pattern} escape '\\'`,
            exists(
              db
                .select({ _: sql`1` })
                .from(categories)
                .where(
                  and(
                    eq(
                      categories.id,
                      sql`case when ${posts.draftSnapshotJson} is not null then ${posts.draftSnapshotJson}->>'categoryId' else ${posts.categoryId} end`,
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
      const base = db
        .select(adminSummaryColumns)
        .from(posts)
        .where(whereClause)
        .orderBy(desc(posts.updatedAt), desc(posts.id));
      const rowsQuery =
        limit !== undefined && offset !== undefined
          ? base.limit(limit).offset(offset)
          : limit !== undefined
            ? base.limit(limit)
            : offset !== undefined
              ? base.offset(offset)
              : base;
      const [[countRow], rows] = await Promise.all([
        db.select({ total: count() }).from(posts).where(whereClause),
        rowsQuery,
      ]);
      return { rows, total: Number(countRow?.total ?? 0) };
    },
    countAdminByStatus: async (now = new Date()) => {
      const [row] = await db
        .select({
          all: count(),
          published: sql<number>`count(*) filter (where ${buildAdminStatusCondition("published", now)})`,
          scheduled: sql<number>`count(*) filter (where ${buildAdminStatusCondition("scheduled", now)})`,
          draft: sql<number>`count(*) filter (where ${buildAdminStatusCondition("draft", now)})`,
          archived: sql<number>`count(*) filter (where ${buildAdminStatusCondition("archived", now)})`,
        })
        .from(posts)
        .where(ne(posts.status, "deleted"));
      return {
        all: Number(row?.all ?? 0),
        published: Number(row?.published ?? 0),
        draft: Number(row?.draft ?? 0),
        scheduled: Number(row?.scheduled ?? 0),
        archived: Number(row?.archived ?? 0),
      };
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
          const isDraftMismatch = latest !== undefined && latest.draftVersion !== post.draftVersion;
          throw new PostError(
            isDraftMismatch ? "draft_conflict" : "version_conflict",
            409,
            isDraftMismatch ? "Draft was modified concurrently" : "Post was modified concurrently",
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

        throw new PostError("version_conflict", 409, "Cannot discard draft for this post status", {
          currentStatus: post.status,
          currentVersion: post.version,
          currentDraftVersion: post.draftVersion,
        });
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
                and(indexable(now), gte(posts.publishedAt, dueSince), lte(posts.publishedAt, now)),
              )
          : [];
        for (const doc of newlyLive) await enqueueSearchTx(tx, doc.id);
        return { newlyLive, nextScheduledAt: await findNextScheduledTx(tx, now) };
      }),
  };
}
