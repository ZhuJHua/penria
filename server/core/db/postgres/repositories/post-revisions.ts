import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { RestorePostRevisionWarnings } from "../../../../../shared/contracts";
import {
  extractReferencedMediaIds,
  pruneMissingMediaFromDoc,
} from "../../../../../shared/editor/schema/ast";
import type { PostRevisionReason } from "../../../../../shared/schema";
import { PostError } from "../../../errors";
import {
  AUTO_REVISION_INTERVAL_MS,
  assertActivePost,
  assertPostVersions,
  assertRevisionRestorable,
  draftPatch,
  draftProtection,
  extractWorkingSnapshot,
  isEmptyRevisionSnapshot,
  isRevisionSnapshotEqual,
  MAX_AUTO_REVISIONS_PER_POST,
  mergeDraftSnapshot,
  normalizeTagIds,
  type RevisionSnapshot,
  throwPostConcurrencyError,
} from "../../repositories/post-rules";
import type { PostRepository, PostRevisionSummary } from "../../repositories/types";
import type { PenriaPostgresDatabase } from "../client";
import { categories, media, postRevisions, posts, tags } from "../schema";
import {
  findPostByIdTx,
  getPostTagIdsTx,
  LOCK_MEDIA_VISIBILITY,
  LOCK_TAXONOMY,
  type PgExecutor,
  setPostTagsTx,
} from "./shared";

const revisionSummaryColumns = {
  id: postRevisions.id,
  postId: postRevisions.postId,
  reason: postRevisions.reason,
  label: postRevisions.label,
  title: postRevisions.title,
  createdAt: postRevisions.createdAt,
};

const revisionSnapshotColumns = {
  title: postRevisions.title,
  excerpt: postRevisions.excerpt,
  contentJson: postRevisions.contentJson,
  coverMediaId: postRevisions.coverMediaId,
  categoryId: postRevisions.categoryId,
  tagIds: postRevisions.tagIds,
};

async function insertRevisionTx(
  tx: PgExecutor,
  postId: string,
  reason: PostRevisionReason,
  label: string | null,
  snapshot: RevisionSnapshot,
  now: Date,
): Promise<PostRevisionSummary> {
  const [row] = await tx
    .insert(postRevisions)
    .values({ ...snapshot, postId, reason, label, createdAt: now })
    .returning(revisionSummaryColumns);
  return row!;
}

export async function recordAutoRevisionIfDueTx(
  tx: PgExecutor,
  postId: string,
  snapshot: RevisionSnapshot,
  now: Date,
): Promise<void> {
  const [latestMeta] = await tx
    .select({ id: postRevisions.id, createdAt: postRevisions.createdAt })
    .from(postRevisions)
    .where(eq(postRevisions.postId, postId))
    .orderBy(desc(postRevisions.createdAt), desc(postRevisions.id))
    .limit(1);

  if (latestMeta) {
    if (now.getTime() - latestMeta.createdAt.getTime() < AUTO_REVISION_INTERVAL_MS) return;
    const [latestSnapshot] = await tx
      .select(revisionSnapshotColumns)
      .from(postRevisions)
      .where(eq(postRevisions.id, latestMeta.id))
      .limit(1);
    if (latestSnapshot && isRevisionSnapshotEqual(snapshot, latestSnapshot)) return;
  }

  if (isEmptyRevisionSnapshot(snapshot)) return;
  await insertRevisionTx(tx, postId, "auto", null, snapshot, now);
  await tx.execute(sql`
    DELETE FROM post_revisions
    WHERE post_id = ${postId}
      AND reason = 'auto'
      AND id NOT IN (
        SELECT id
        FROM post_revisions
        WHERE post_id = ${postId}
          AND reason = 'auto'
        ORDER BY created_at DESC, id DESC
        LIMIT ${MAX_AUTO_REVISIONS_PER_POST}
      )
  `);
}

export async function recordPublishRevisionTx(
  tx: PgExecutor,
  postId: string,
  snapshot: RevisionSnapshot,
  now: Date,
): Promise<void> {
  const [latestPublish] = await tx
    .select(revisionSnapshotColumns)
    .from(postRevisions)
    .where(and(eq(postRevisions.postId, postId), eq(postRevisions.reason, "publish")))
    .orderBy(desc(postRevisions.createdAt), desc(postRevisions.id))
    .limit(1);

  if (latestPublish && isRevisionSnapshotEqual(snapshot, latestPublish)) return;
  await insertRevisionTx(tx, postId, "publish", null, snapshot, now);
}

export async function deletePostRevisionsTx(tx: PgExecutor, postId: string): Promise<void> {
  await tx.delete(postRevisions).where(eq(postRevisions.postId, postId));
}

export function createPostgresPostRevisionMethods(
  db: PenriaPostgresDatabase,
): Pick<
  PostRepository,
  | "listRevisions"
  | "findRevisionById"
  | "createRevisionAtomic"
  | "restoreRevisionAtomic"
  | "deleteRevision"
> {
  return {
    listRevisions: async (postId, options) => {
      const limit = options?.limit ?? 50;
      const [post] = await db
        .select({ status: posts.status })
        .from(posts)
        .where(eq(posts.id, postId));
      assertActivePost(post);
      const rows = await db
        .select(revisionSummaryColumns)
        .from(postRevisions)
        .where(eq(postRevisions.postId, postId))
        .orderBy(desc(postRevisions.createdAt), desc(postRevisions.id))
        .limit(limit + 1);
      const hasMore = rows.length > limit;
      return { revisions: hasMore ? rows.slice(0, limit) : rows, hasMore };
    },

    findRevisionById: async (postId, revisionId) => {
      const [row] = await db
        .select()
        .from(postRevisions)
        .where(and(eq(postRevisions.id, revisionId), eq(postRevisions.postId, postId)))
        .limit(1);
      return row;
    },

    createRevisionAtomic: ({ postId, label, now = new Date() }) =>
      db.transaction(async (tx) => {
        const [post] = await tx.select().from(posts).where(eq(posts.id, postId)).for("update");
        assertActivePost(post);
        const snapshot = extractWorkingSnapshot(post, await getPostTagIdsTx(tx, post.id));
        return insertRevisionTx(tx, post.id, "manual", label ?? null, snapshot, now);
      }),

    restoreRevisionAtomic: ({
      postId,
      revisionId,
      expectedVersion,
      expectedDraftVersion,
      baseOrigin,
      now = new Date(),
    }) =>
      db.transaction(async (tx) => {
        // Lock order: media visibility (7015202) -> taxonomy (7015204) -> post row lock.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_TAXONOMY})`);
        const [post] = await tx.select().from(posts).where(eq(posts.id, postId)).for("update");
        assertActivePost(post);
        assertRevisionRestorable(post);
        assertPostVersions(post, { expectedVersion, expectedDraftVersion });

        const [revision] = await tx
          .select()
          .from(postRevisions)
          .where(and(eq(postRevisions.id, revisionId), eq(postRevisions.postId, post.id)))
          .limit(1);
        if (!revision) {
          throw new PostError("revision_not_found", 404, "Revision not found");
        }

        const [cover] = revision.coverMediaId
          ? await tx
              .select({ id: media.id })
              .from(media)
              .where(and(eq(media.id, revision.coverMediaId), eq(media.status, "ready")))
          : [];
        const coverMediaId = cover?.id ?? null;
        const [category] = revision.categoryId
          ? await tx
              .select({ id: categories.id })
              .from(categories)
              .where(eq(categories.id, revision.categoryId))
          : [];
        const categoryId = category?.id ?? null;

        const existingTagRows = revision.tagIds.length
          ? await tx
              .select({ id: tags.id })
              .from(tags)
              .where(inArray(tags.id, revision.tagIds))
              .for("share")
          : [];
        const existingTagIds = normalizeTagIds(existingTagRows.map((row) => row.id));
        const droppedTagCount = revision.tagIds.length - existingTagIds.length;

        const referencedMediaIds = [...extractReferencedMediaIds(revision.contentJson, baseOrigin)];
        let contentJson = revision.contentJson;
        let droppedMediaCount = 0;
        if (referencedMediaIds.length) {
          const readyRows = await tx
            .select({ id: media.id })
            .from(media)
            .where(and(inArray(media.id, referencedMediaIds), eq(media.status, "ready")));
          const readyMediaIds = new Set(readyRows.map((row) => row.id));
          const pruned = pruneMissingMediaFromDoc(revision.contentJson, readyMediaIds, baseOrigin);
          contentJson = pruned.doc;
          droppedMediaCount = pruned.droppedCount;
        }

        const warnings: RestorePostRevisionWarnings = {
          droppedCover: coverMediaId !== revision.coverMediaId,
          droppedCategory: categoryId !== revision.categoryId,
          droppedTagCount,
          droppedMediaCount,
        };
        const targetSnapshot: RevisionSnapshot = {
          title: revision.title,
          excerpt: revision.excerpt,
          contentJson,
          coverMediaId,
          categoryId,
          tagIds: existingTagIds,
        };

        const currentSnapshot = extractWorkingSnapshot(post, await getPostTagIdsTx(tx, post.id));
        if (isRevisionSnapshotEqual(currentSnapshot, targetSnapshot)) {
          return { post, warnings };
        }

        await insertRevisionTx(tx, post.id, "pre_restore", null, currentSnapshot, now);

        const protection = draftProtection(post);
        if (post.status === "published") {
          const snapshot = mergeDraftSnapshot(post, targetSnapshot, {
            ...targetSnapshot,
            visibility: protection.visibility,
          });
          const updated = await tx
            .update(posts)
            .set({
              draftSnapshotJson: snapshot,
              draftPasswordHash: protection.passwordHash,
              draftBaseVersion: post.version,
              draftVersion: sql`${posts.draftVersion} + 1`,
              draftUpdatedAt: now,
            })
            .where(
              and(
                eq(posts.id, post.id),
                eq(posts.status, "published"),
                eq(posts.version, expectedVersion),
                eq(posts.draftVersion, expectedDraftVersion),
              ),
            )
            .returning({ id: posts.id });
          if (updated.length !== 1) {
            const latest = await findPostByIdTx(tx, post.id);
            throwPostConcurrencyError(
              latest,
              latest !== undefined && latest.version !== expectedVersion,
            );
          }
          return { post: (await findPostByIdTx(tx, post.id))!, warnings };
        }

        const { tagIds, ...fields } = targetSnapshot;
        const patch = draftPatch(post, fields, { ...fields, slug: post.slug }, protection);
        const updated = await tx
          .update(posts)
          .set({
            ...patch,
            draftVersion: sql`${posts.draftVersion} + 1`,
            draftUpdatedAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(posts.id, post.id),
              eq(posts.status, "draft"),
              eq(posts.version, expectedVersion),
              eq(posts.draftVersion, expectedDraftVersion),
            ),
          )
          .returning({ id: posts.id });
        if (updated.length !== 1) {
          const latest = await findPostByIdTx(tx, post.id);
          throwPostConcurrencyError(
            latest,
            latest !== undefined && latest.version !== expectedVersion,
          );
        }
        await setPostTagsTx(tx, post.id, tagIds);
        return { post: (await findPostByIdTx(tx, post.id))!, warnings };
      }),

    deleteRevision: (postId, revisionId) =>
      db.transaction(async (tx) => {
        const [post] = await tx
          .select({ status: posts.status })
          .from(posts)
          .where(eq(posts.id, postId));
        assertActivePost(post);
        const deleted = await tx
          .delete(postRevisions)
          .where(and(eq(postRevisions.id, revisionId), eq(postRevisions.postId, postId)))
          .returning({ id: postRevisions.id });
        return deleted.length === 1;
      }),
  };
}
