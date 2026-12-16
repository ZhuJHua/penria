import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { MediaConflictError } from "../../../errors";
import { isMediaReferencedByPost } from "../../repositories/helpers";
import type { Media, MediaRepository } from "../../repositories/types";
import type { PenriaDatabase } from "../client";
import { media, posts } from "../schema";
import { collectOtherMediaTx, type RunSqliteTx } from "./shared";

export function createSqliteMediaRepository(
  db: PenriaDatabase,
  runTx: RunSqliteTx,
): MediaRepository {
  const findBySha256Sync = (hash: string) =>
    db.select().from(media).where(eq(media.sha256, hash)).get();

  return {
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
          if (collectOtherMediaTx(tx, false, baseOrigin).has(id)) {
            throw new MediaConflictError(
              "media_in_use",
              409,
              "Media is referenced by a page or moment",
            );
          }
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
  };
}
