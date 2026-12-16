import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { MediaConflictError } from "../../../errors";
import { isMediaReferencedByPost } from "../../repositories/helpers";
import type { Media, MediaRepository } from "../../repositories/types";
import type { PenriaPostgresDatabase } from "../client";
import { media, posts } from "../schema";
import { collectOtherMediaTx, LOCK_MEDIA_VISIBILITY } from "./shared";

export function createPostgresMediaRepository(db: PenriaPostgresDatabase): MediaRepository {
  async function findBySha256(hash: string): Promise<Media | undefined> {
    const [row] = await db.select().from(media).where(eq(media.sha256, hash)).limit(1);
    return row;
  }

  return {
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
          if ((await collectOtherMediaTx(tx, false, baseOrigin)).has(id)) {
            throw new MediaConflictError(
              "media_in_use",
              409,
              "Media is referenced by a page or moment",
            );
          }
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
  };
}
