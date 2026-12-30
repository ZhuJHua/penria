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
import type { PenriaDatabase } from "../client";
import { categories, media, postRevisions, posts } from "../schema";
import {
  findExistingTagIdsTx,
  findPostByIdTx,
  getPostTagIdsTx,
  type RunSqliteTx,
  type SqliteExecutor,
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

function insertRevisionTx(
  tx: SqliteExecutor,
  postId: string,
  reason: PostRevisionReason,
  label: string | null,
  snapshot: RevisionSnapshot,
  now: Date,
): PostRevisionSummary {
  return tx
    .insert(postRevisions)
    .values({ ...snapshot, postId, reason, label, createdAt: now })
    .returning(revisionSummaryColumns)
    .get();
}

export function recordAutoRevisionIfDueTx(
  tx: SqliteExecutor,
  postId: string,
  snapshot: RevisionSnapshot,
  now: Date,
): void {
  const latestMeta = tx
    .select({ id: postRevisions.id, createdAt: postRevisions.createdAt })
    .from(postRevisions)
    .where(eq(postRevisions.postId, postId))
    .orderBy(desc(postRevisions.createdAt), desc(postRevisions.id))
    .limit(1)
    .get();

  if (latestMeta) {
    if (now.getTime() - latestMeta.createdAt.getTime() < AUTO_REVISION_INTERVAL_MS) return;
    const latestSnapshot = tx
      .select(revisionSnapshotColumns)
      .from(postRevisions)
      .where(eq(postRevisions.id, latestMeta.id))
      .get();
    if (latestSnapshot && isRevisionSnapshotEqual(snapshot, latestSnapshot)) return;
  }

  if (isEmptyRevisionSnapshot(snapshot)) return;
  insertRevisionTx(tx, postId, "auto", null, snapshot, now);
  tx.run(sql`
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

export function recordPublishRevisionTx(
  tx: SqliteExecutor,
  postId: string,
  snapshot: RevisionSnapshot,
  now: Date,
): void {
  const latestPublish = tx
    .select(revisionSnapshotColumns)
    .from(postRevisions)
    .where(and(eq(postRevisions.postId, postId), eq(postRevisions.reason, "publish")))
    .orderBy(desc(postRevisions.createdAt), desc(postRevisions.id))
    .limit(1)
    .get();

  if (latestPublish && isRevisionSnapshotEqual(snapshot, latestPublish)) return;
  insertRevisionTx(tx, postId, "publish", null, snapshot, now);
}

export function deletePostRevisionsTx(tx: SqliteExecutor, postId: string): void {
  tx.delete(postRevisions).where(eq(postRevisions.postId, postId)).run();
}

export function createSqlitePostRevisionMethods(
  db: PenriaDatabase,
  runTx: RunSqliteTx,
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
      const post = db
        .select({ status: posts.status })
        .from(posts)
        .where(eq(posts.id, postId))
        .get();
      assertActivePost(post);
      const rows = db
        .select(revisionSummaryColumns)
        .from(postRevisions)
        .where(eq(postRevisions.postId, postId))
        .orderBy(desc(postRevisions.createdAt), desc(postRevisions.id))
        .limit(limit + 1)
        .all();
      const hasMore = rows.length > limit;
      return { revisions: hasMore ? rows.slice(0, limit) : rows, hasMore };
    },

    findRevisionById: async (postId, revisionId) =>
      db
        .select()
        .from(postRevisions)
        .where(and(eq(postRevisions.id, revisionId), eq(postRevisions.postId, postId)))
        .get(),

    createRevisionAtomic: async ({ postId, label, now = new Date() }) =>
      runTx((tx) => {
        const post = findPostByIdTx(tx, postId);
        assertActivePost(post);
        const snapshot = extractWorkingSnapshot(post, getPostTagIdsTx(tx, post.id));
        return insertRevisionTx(tx, post.id, "manual", label ?? null, snapshot, now);
      }, "immediate"),

    restoreRevisionAtomic: async ({
      postId,
      revisionId,
      expectedVersion,
      expectedDraftVersion,
      baseOrigin,
      now = new Date(),
    }) =>
      runTx((tx) => {
        const post = findPostByIdTx(tx, postId);
        assertActivePost(post);
        assertRevisionRestorable(post);
        assertPostVersions(post, { expectedVersion, expectedDraftVersion });

        const revision = tx
          .select()
          .from(postRevisions)
          .where(and(eq(postRevisions.id, revisionId), eq(postRevisions.postId, post.id)))
          .get();
        if (!revision) {
          throw new PostError("revision_not_found", 404, "Revision not found");
        }

        const cover = revision.coverMediaId
          ? tx
              .select({ id: media.id })
              .from(media)
              .where(and(eq(media.id, revision.coverMediaId), eq(media.status, "ready")))
              .get()
          : undefined;
        const coverMediaId = cover?.id ?? null;
        const category = revision.categoryId
          ? tx
              .select({ id: categories.id })
              .from(categories)
              .where(eq(categories.id, revision.categoryId))
              .get()
          : undefined;
        const categoryId = category?.id ?? null;

        const existingTagIds = revision.tagIds.length
          ? normalizeTagIds(findExistingTagIdsTx(tx, revision.tagIds))
          : [];
        const droppedTagCount = revision.tagIds.length - existingTagIds.length;

        const referencedMediaIds = [...extractReferencedMediaIds(revision.contentJson, baseOrigin)];
        let contentJson = revision.contentJson;
        let droppedMediaCount = 0;
        if (referencedMediaIds.length) {
          const readyRows = tx
            .select({ id: media.id })
            .from(media)
            .where(and(inArray(media.id, referencedMediaIds), eq(media.status, "ready")))
            .all();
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

        const currentSnapshot = extractWorkingSnapshot(post, getPostTagIdsTx(tx, post.id));
        if (isRevisionSnapshotEqual(currentSnapshot, targetSnapshot)) {
          return { post, warnings };
        }

        insertRevisionTx(tx, post.id, "pre_restore", null, currentSnapshot, now);

        const protection = draftProtection(post);
        if (post.status === "published") {
          const snapshot = mergeDraftSnapshot(post, targetSnapshot, {
            ...targetSnapshot,
            visibility: protection.visibility,
          });
          const updated =
            tx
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
              .run().changes === 1;
          if (!updated) {
            const latest = findPostByIdTx(tx, post.id);
            throwPostConcurrencyError(
              latest,
              latest !== undefined && latest.version !== expectedVersion,
            );
          }
          return { post: findPostByIdTx(tx, post.id)!, warnings };
        }

        const { tagIds, ...fields } = targetSnapshot;
        const patch = draftPatch(post, fields, { ...fields, slug: post.slug }, protection);
        const updated =
          tx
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
            .run().changes === 1;
        if (!updated) {
          const latest = findPostByIdTx(tx, post.id);
          throwPostConcurrencyError(
            latest,
            latest !== undefined && latest.version !== expectedVersion,
          );
        }
        setPostTagsTx(tx, post.id, tagIds);
        return { post: findPostByIdTx(tx, post.id)!, warnings };
      }, "immediate"),

    deleteRevision: async (postId, revisionId) =>
      runTx((tx) => {
        const post = tx
          .select({ status: posts.status })
          .from(posts)
          .where(eq(posts.id, postId))
          .get();
        assertActivePost(post);
        return (
          tx
            .delete(postRevisions)
            .where(and(eq(postRevisions.id, revisionId), eq(postRevisions.postId, postId)))
            .run().changes === 1
        );
      }, "immediate"),
  };
}
