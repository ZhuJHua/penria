import { and, desc, eq, sql } from "drizzle-orm";
import { MomentConflictError } from "../../../errors";
import type { MomentRepository } from "../../repositories/types";
import type { PenriaDatabase } from "../client";
import { moments } from "../schema";
import { assertInlineMediaValidTx, type RunSqliteTx, reconcileMediaVisibilityTx } from "./shared";

export function createSqliteMomentRepository(
  db: PenriaDatabase,
  runTx: RunSqliteTx,
): MomentRepository {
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
            tag
              ? sql`exists (select 1 from json_each(${moments.tags}) where value=${tag})`
              : undefined,
          ),
        )
        .orderBy(desc(moments.pinned), desc(moments.createdAt), desc(moments.id))
        .limit(pageSize + (lookahead ? 1 : 0))
        .offset((page - 1) * pageSize)
        .all(),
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
      const row = db
        .select({ latestAt: sql<number | bigint | null>`max(${moments.createdAt})` })
        .from(moments)
        .where(eq(moments.visibility, "public"))
        .get();
      return row?.latestAt != null ? new Date(Number(row.latestAt)) : null;
    },
    listDistinctPublicTags: async () =>
      db
        .all<{ tag: string }>(
          sql`select distinct j.value as tag from moments m,json_each(m.tags) j where m.visibility='public' order by tag`,
        )
        .map((row) => row.tag),
    getById: async (id) => (await db.select().from(moments).where(eq(moments.id, id)).limit(1))[0],
    create: async (input, baseOrigin) =>
      runTx((tx) => {
        assertInlineMediaValidTx(tx, input.contentMd, baseOrigin);
        const [row] = tx.insert(moments).values(input).returning().all();
        if (row) reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
        return row!;
      }, "immediate"),
    update: async (id, { expectedUpdatedAt, ...patch }, baseOrigin) =>
      runTx((tx) => {
        if (patch.contentMd) assertInlineMediaValidTx(tx, patch.contentMd, baseOrigin);
        const [row] = tx
          .update(moments)
          .set({ ...patch, updatedAt: sql`max(${moments.updatedAt} + 1, ${Date.now()})` })
          .where(
            and(eq(moments.id, id), expectedUpdatedAt && eq(moments.updatedAt, expectedUpdatedAt)),
          )
          .returning()
          .all();
        if (
          !row &&
          expectedUpdatedAt &&
          tx.select({ id: moments.id }).from(moments).where(eq(moments.id, id)).get()
        ) {
          throw new MomentConflictError();
        }
        if (row) reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
        return row;
      }, "immediate"),
    delete: async (id, baseOrigin) =>
      runTx((tx) => {
        const [row] = tx
          .delete(moments)
          .where(eq(moments.id, id))
          .returning({ id: moments.id })
          .all();
        if (row) reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
        return Boolean(row);
      }, "immediate"),
  };
}
