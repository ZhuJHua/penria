import { and, desc, eq, gt, ne } from "drizzle-orm";
import { PostError } from "../../../errors";
import type { PageRepository } from "../../repositories/types";
import type { PenriaDatabase } from "../client";
import { pages } from "../schema";
import { assertInlineMediaValidTx, type RunSqliteTx, reconcileMediaVisibilityTx } from "./shared";

export function createSqlitePageRepository(db: PenriaDatabase, runTx: RunSqliteTx): PageRepository {
  return {
    list: async ({ publishedOnly = false } = {}) =>
      db
        .select()
        .from(pages)
        .where(publishedOnly ? eq(pages.status, "published") : undefined)
        .orderBy(desc(pages.updatedAt), pages.id),
    getBySlug: async (slug) =>
      (await db.select().from(pages).where(eq(pages.slug, slug)).limit(1))[0],
    listNavPages: async () =>
      db
        .select({ id: pages.id, slug: pages.slug, title: pages.title, navOrder: pages.navOrder })
        .from(pages)
        .where(and(eq(pages.status, "published"), eq(pages.showInNav, true)))
        .orderBy(pages.navOrder, pages.id),
    listOutdated: async (rendererVersion, limit, after) =>
      db
        .select()
        .from(pages)
        .where(
          and(
            eq(pages.status, "published"),
            ne(pages.rendererVersion, rendererVersion),
            after ? gt(pages.id, after) : undefined,
          ),
        )
        .orderBy(pages.id)
        .limit(limit),
    storeRender: async (id, version, rendered) =>
      (
        await db
          .update(pages)
          .set({
            contentHtml: rendered.html,
            tocJson: rendered.toc,
            rendererVersion: rendered.rendererVersion,
          })
          .where(and(eq(pages.id, id), eq(pages.version, version), eq(pages.status, "published")))
          .returning({ id: pages.id })
      ).length === 1,
    getById: async (id) => (await db.select().from(pages).where(eq(pages.id, id)).limit(1))[0],
    create: async (input, baseOrigin) =>
      runTx((tx) => {
        if (
          input.slug &&
          tx.select({ id: pages.id }).from(pages).where(eq(pages.slug, input.slug)).limit(1).all()
            .length
        ) {
          throw new PostError("slug_conflict", 409, "Page slug already in use");
        }
        assertInlineMediaValidTx(tx, input.contentJson, baseOrigin);
        const [row] = tx.insert(pages).values(input).returning().all();
        if (row) reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
        return row!;
      }, "immediate"),
    update: async (id, patch, expectedVersion, baseOrigin) =>
      runTx((tx) => {
        if (
          patch.slug &&
          tx
            .select({ id: pages.id })
            .from(pages)
            .where(and(eq(pages.slug, patch.slug), ne(pages.id, id)))
            .limit(1)
            .all().length
        ) {
          throw new PostError("slug_conflict", 409, "Page slug already in use");
        }
        if (patch.contentJson) assertInlineMediaValidTx(tx, patch.contentJson, baseOrigin);
        const [row] = tx
          .update(pages)
          .set({ ...patch, updatedAt: new Date(), version: expectedVersion + 1 })
          .where(and(eq(pages.id, id), eq(pages.version, expectedVersion)))
          .returning()
          .all();
        if (row) reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
        return row;
      }, "immediate"),
    delete: async (id, baseOrigin) =>
      runTx((tx) => {
        const [row] = tx.delete(pages).where(eq(pages.id, id)).returning({ id: pages.id }).all();
        if (row) reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
        return Boolean(row);
      }, "immediate"),
  };
}
