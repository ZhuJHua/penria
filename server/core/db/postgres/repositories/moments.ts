import { and, desc, eq, sql } from "drizzle-orm";
import { MomentConflictError } from "../../../errors";
import type { MomentRepository } from "../../repositories/types";
import type { PenriaPostgresDatabase } from "../client";
import { moments } from "../schema";
import {
  assertInlineMediaValidTx,
  LOCK_MEDIA_VISIBILITY,
  reconcileMediaVisibilityTx,
} from "./shared";

export function createPostgresMomentRepository(db: PenriaPostgresDatabase): MomentRepository {
  return {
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
    getById: async (id) => (await db.select().from(moments).where(eq(moments.id, id)).limit(1))[0],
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
            and(eq(moments.id, id), expectedUpdatedAt && eq(moments.updatedAt, expectedUpdatedAt)),
          )
          .returning();
        if (
          !row &&
          expectedUpdatedAt &&
          (await tx.select({ id: moments.id }).from(moments).where(eq(moments.id, id)))[0]
        ) {
          throw new MomentConflictError();
        }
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
  };
}
