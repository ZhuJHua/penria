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
import { extractReferencedMediaIds } from "../../../../../shared/editor/schema";
import type { PostVisibility } from "../../../../../shared/schema";
import { PostError } from "../../../errors";
import { resolveAccess } from "../../../services/post-access";
import {
  escapeLikePattern,
  generateShortId,
  POST_SLUG_SEQ_KEY,
  resolvePostNeighbors,
  splitSearchTerms,
} from "../../repositories/helpers";
import {
  assertActivePost,
  assertPostVersions,
  assertTagsExist,
  checkWithdrawVersions,
  clearedDraft,
  draftPatch,
  draftProtection,
  extractWorkingSnapshot,
  isPinOnlySave,
  mergeDraftSnapshot,
  newPostFields,
  parsePostSlug,
  pinPatch,
  postCreateRecord,
  publishPatch,
  resolveIdempotentPostCreate,
  throwPostConcurrencyError,
  withdrawPatch,
  withdrawSlugCandidate,
} from "../../repositories/post-rules";
import type {
  AdminPostFilterStatus,
  CreatePostAtomicInput,
  CreatePostAtomicResult,
  Post,
  PostRepository,
  PostSearchSummary,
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
  createPostgresPostRevisionMethods,
  deletePostRevisionsTx,
  recordAutoRevisionIfDueTx,
  recordPublishRevisionTx,
} from "./post-revisions";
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

const chronologicalOrder = [
  desc(sql`coalesce(${posts.publishedAt}, ${posts.createdAt})`),
  desc(posts.id),
];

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
    const slug = parsePostSlug(trimmed);
    const existing = await findPostBySlugTx(tx, slug);
    if (existing && existing.id !== excludePostId) {
      throw new PostError("slug_conflict", 409, "Slug already in use");
    }
    return slug;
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
    assertTagsExist(uniqueExplicit, await findExistingTagIdsTx(tx, uniqueExplicit));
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
    listFeedPosts: async (limit, now = new Date()) =>
      db
        .select({
          id: posts.id,
          slug: posts.slug,
          title: posts.title,
          excerpt: posts.excerpt,
          contentHtml: posts.contentHtml,
          categoryId: posts.categoryId,
          publishedAt: posts.publishedAt,
          createdAt: posts.createdAt,
          updatedAt: posts.updatedAt,
        })
        .from(posts)
        .where(indexable(now))
        .orderBy(...chronologicalOrder)
        .limit(limit),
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
            ? chronologicalOrder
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

        const fields = newPostFields(params, { slug, coverMediaId, categoryId }, now);
        let post: Post;
        try {
          const [inserted] = await tx.insert(posts).values(fields).returning();
          post = inserted!;
        } catch (error) {
          mapSlugError(error);
        }
        await setPostTagsTx(tx, post.id, tagIds);
        if (fields.status === "published") {
          await recordPublishRevisionTx(
            tx,
            post.id,
            {
              title: post.title,
              excerpt: post.excerpt,
              contentJson: post.contentJson,
              coverMediaId: post.coverMediaId,
              categoryId: post.categoryId,
              tagIds,
            },
            now,
          );
          await enqueueSearchTx(tx, post.id);
          await reconcileMediaVisibilityTx(tx, now, params.baseOrigin);
        }
        if (params.idempotency) {
          await setIdempotencyTx(tx, postCreateRecord(params.idempotency, post, now));
        }
        return {
          kind: "created",
          post: (await findPostByIdTx(tx, post.id))!,
          initialVersion: post.version,
          initialDraftVersion: post.draftVersion,
          ...(fields.status === "published"
            ? { nextScheduledAt: await findNextScheduledTx(tx, now) }
            : {}),
        };
      }),
    saveDraftAtomic: ({
      id,
      input,
      baseOrigin,
      passwordHash,
      now = new Date(),
      autoRevisionIntervalMs,
    }: SaveDraftAtomicInput): Promise<Post> =>
      db.transaction(async (tx) => {
        // Acquire media visibility lock before reading post so a concurrent publish/withdraw cannot race our branch decision.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
        const post = await findPostByIdTx(tx, id);
        assertActivePost(post);

        const protection = draftProtection(post, input.visibility, passwordHash);
        if (isPinOnlySave(post, input, passwordHash)) {
          const expectedVersion = input.expectedVersion ?? post.version;
          assertPostVersions(post, {
            expectedVersion,
            expectedDraftVersion: input.expectedDraftVersion,
          });
          const updated = await tx
            .update(posts)
            .set({
              ...pinPatch(post, input.pinned!),
              draftVersion: sql`${posts.draftVersion} + 1`,
              updatedAt: now,
            })
            .where(
              and(
                eq(posts.id, post.id),
                eq(posts.version, expectedVersion),
                eq(posts.draftVersion, post.draftVersion),
              ),
            )
            .returning({ id: posts.id });
          if (updated.length !== 1) {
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
          const coverMediaId =
            input.coverMediaId !== undefined
              ? await assertCoverValidTx(tx, input.coverMediaId)
              : (prev ?? post).coverMediaId;
          const categoryId =
            input.categoryId !== undefined
              ? await assertCategoryValidTx(tx, input.categoryId)
              : (prev ?? post).categoryId;
          const contentJson = input.contentJson ?? prev?.contentJson ?? post.contentJson;
          await assertInlineMediaValidTx(tx, contentJson, baseOrigin);
          const tagIds = await resolveAndValidateTagIdsTx(
            tx,
            input.tagIds,
            input.tags,
            prev ? prev.tagIds : existingLiveTagIds,
          );
          const snapshot = mergeDraftSnapshot(post, input, {
            coverMediaId,
            categoryId,
            tagIds,
            visibility: protection.visibility,
            contentJson,
          });

          const saved = await tx
            .update(posts)
            .set({
              draftSnapshotJson: snapshot,
              draftPasswordHash: protection.passwordHash,
              draftBaseVersion: post.draftBaseVersion ?? post.version,
              draftVersion: sql`${posts.draftVersion} + 1`,
              draftUpdatedAt: now,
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
          const updatedPost = (await findPostByIdTx(tx, id))!;
          await recordAutoRevisionIfDueTx(
            tx,
            post.id,
            extractWorkingSnapshot(updatedPost, existingLiveTagIds),
            now,
            autoRevisionIntervalMs,
          );
          return updatedPost;
        }

        const trimmedDraftSlug = input.slug?.trim();
        const slug =
          trimmedDraftSlug && trimmedDraftSlug.toLowerCase() !== post.slug
            ? await resolveSlugTx(tx, trimmedDraftSlug, post.id)
            : post.slug;
        const coverMediaId =
          input.coverMediaId !== undefined
            ? await assertCoverValidTx(tx, input.coverMediaId)
            : post.coverMediaId;
        const categoryId =
          input.categoryId !== undefined
            ? await assertCategoryValidTx(tx, input.categoryId)
            : post.categoryId;
        const contentJson = input.contentJson ?? post.contentJson;
        await assertInlineMediaValidTx(tx, contentJson, baseOrigin);
        const patch = draftPatch(
          post,
          input,
          { slug, coverMediaId, categoryId, contentJson },
          protection,
        );
        const tagIds = await resolveAndValidateTagIdsTx(
          tx,
          input.tagIds,
          input.tags,
          existingLiveTagIds,
        );

        let savedRows: { id: string }[];
        try {
          savedRows = await tx
            .update(posts)
            .set({
              ...patch,
              draftUpdatedAt: now,
              updatedAt: now,
              draftVersion: sql`${posts.draftVersion} + 1`,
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
        await setPostTagsTx(tx, post.id, tagIds);
        const updatedPost = (await findPostByIdTx(tx, id))!;
        await recordAutoRevisionIfDueTx(
          tx,
          post.id,
          extractWorkingSnapshot(updatedPost, tagIds),
          now,
          autoRevisionIntervalMs,
        );
        return updatedPost;
      }),
    publishAtomic: (params: PublishPostAtomicInput) =>
      db.transaction(async (tx) => {
        const post = await findPostByIdTx(tx, params.id);
        assertActivePost(post);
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

        let updatedRows: { id: string }[];
        try {
          updatedRows = await tx
            .update(posts)
            .set({
              ...publishPatch(post, params, { slug, coverMediaId, categoryId }, now),
              draftVersion: sql`${posts.draftVersion} + 1`,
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
        const publishedPost = (await findPostByIdTx(tx, params.id))!;
        await recordPublishRevisionTx(
          tx,
          publishedPost.id,
          {
            title: publishedPost.title,
            excerpt: publishedPost.excerpt,
            contentJson: publishedPost.contentJson,
            coverMediaId: publishedPost.coverMediaId,
            categoryId: publishedPost.categoryId,
            tagIds,
          },
          now,
        );
        await enqueueSearchTx(tx, post.id);
        await reconcileMediaVisibilityTx(tx, now, params.baseOrigin);

        return {
          post: publishedPost,
          nextScheduledAt: await findNextScheduledTx(tx, now),
        };
      }),
    withdrawAtomic: (id, input = {}, baseOrigin) =>
      db.transaction(async (tx) => {
        const now = new Date();
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
        const [post] = await tx.select().from(posts).where(eq(posts.id, id)).for("update");
        assertActivePost(post);
        checkWithdrawVersions(post, input);
        const snap = post.draftSnapshotJson;
        const candidateSlug = withdrawSlugCandidate(post);
        const slugOwner = candidateSlug ? await findPostBySlugTx(tx, candidateSlug) : undefined;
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
              ...withdrawPatch(post, candidateSlug, slugOwner, now),
              coverMediaId: survivingCoverId,
              categoryId: survivingCategoryId,
              draftVersion: sql`${posts.draftVersion} + 1`,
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
        assertActivePost(post);
        assertPostVersions(post, input, true);

        if (post.status === "draft") {
          const deleted = await tx
            .update(posts)
            .set({
              status: "deleted",
              pinned: false,
              ...clearedDraft,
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
          await deletePostRevisionsTx(tx, post.id);
          await reconcileMediaVisibilityTx(tx, now, baseOrigin);
          return { deleted: true as const, nextScheduledAt: await findNextScheduledTx(tx, now) };
        }

        if (post.status === "published") {
          const cleared = await tx
            .update(posts)
            .set({
              ...clearedDraft,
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
            ...clearedDraft,
            draftVersion: sql`${posts.draftVersion} + 1`,
            updatedAt: now,
            version: sql`${posts.version} + 1`,
          })
          .where(and(eq(posts.id, id), ne(posts.status, "deleted")))
          .returning({ id: posts.id });
        const deleted = rows.length === 1;
        if (deleted) {
          await deletePostRevisionsTx(tx, id);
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
    ...createPostgresPostRevisionMethods(db),
  };
}
