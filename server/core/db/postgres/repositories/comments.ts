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
import type { PenriaPostgresDatabase } from "../client";
import { comments, pages, posts } from "../schema";
import {
  getAllSettingsTx,
  getIdempotencyTx,
  indexable,
  type PgExecutor,
  setIdempotencyTx,
} from "./shared";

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

export function createPostgresCommentRepository(db: PenriaPostgresDatabase): CommentRepository {
  return {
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

        const flaggedForModeration = isAdmin ? false : validateCommentSubmissionPolicy(params, cfg);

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
                await tx.select().from(comments).where(eq(comments.id, parent.rootId)).for("share")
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
          if (parent.status === "spam") {
            throw new CommentError(
              "comment_already_processed",
              409,
              "Cannot reply to a spam comment",
            );
          }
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
  };
}
