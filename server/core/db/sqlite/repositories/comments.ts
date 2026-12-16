import { and, asc, count, desc, eq, getTableColumns, inArray, ne, or, sql } from "drizzle-orm";
import { CommentError } from "../../../errors";
import {
  assertCommentableEntity,
  mapCommentStatusCounts,
  validateCommentReplyParent,
  validateCommentSubmissionPolicy,
} from "../../repositories/helpers";
import type {
  Comment,
  CommentRepository,
  CreateCommentAtomicInput,
  CreateCommentAtomicResult,
} from "../../repositories/types";
import type { PenriaDatabase } from "../client";
import { comments, pages, posts } from "../schema";
import {
  findPostByIdTx,
  getAllSettingsTx,
  getIdempotencyTx,
  indexable,
  type RunSqliteTx,
  type SqliteExecutor,
  setIdempotencyTx,
} from "./shared";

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

export function createSqliteCommentRepository(
  db: PenriaDatabase,
  runTx: RunSqliteTx,
): CommentRepository {
  return {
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

        const flaggedForModeration = isAdmin ? false : validateCommentSubmissionPolicy(params, cfg);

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
        if (parent.status === "spam") {
          throw new CommentError(
            "comment_already_processed",
            409,
            "Cannot reply to a spam comment",
          );
        }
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
  };
}
