import { and, desc, eq, gt, ne, sql } from "drizzle-orm";
import { PostError } from "../../../errors";
import type { PageRepository } from "../../repositories/types";
import type { PenriaPostgresDatabase } from "../client";
import { pages } from "../schema";
import {
  assertInlineMediaValidTx,
  LOCK_MEDIA_VISIBILITY,
  reconcileMediaVisibilityTx,
} from "./shared";

export function createPostgresPageRepository(db: PenriaPostgresDatabase): PageRepository {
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
      db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
        if (
          input.slug &&
          (await tx.select({ id: pages.id }).from(pages).where(eq(pages.slug, input.slug)).limit(1))
            .length
        ) {
          throw new PostError("slug_conflict", 409, "Page slug already in use");
        }
        await assertInlineMediaValidTx(tx, input.contentJson, baseOrigin);
        const [row] = await tx.insert(pages).values(input).returning();
        if (row) await reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
        return row!;
      }),
    update: async (id, patch, expectedVersion, baseOrigin) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
        if (
          patch.slug &&
          (
            await tx
              .select({ id: pages.id })
              .from(pages)
              .where(and(eq(pages.slug, patch.slug), ne(pages.id, id)))
              .limit(1)
          ).length
        ) {
          throw new PostError("slug_conflict", 409, "Page slug already in use");
        }
        if (patch.contentJson) await assertInlineMediaValidTx(tx, patch.contentJson, baseOrigin);
        const [row] = await tx
          .update(pages)
          .set({ ...patch, updatedAt: new Date(), version: expectedVersion + 1 })
          .where(and(eq(pages.id, id), eq(pages.version, expectedVersion)))
          .returning();
        if (row) await reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
        return row;
      }),
    delete: async (id, baseOrigin) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
        const [row] = await tx.delete(pages).where(eq(pages.id, id)).returning({ id: pages.id });
        if (row) await reconcileMediaVisibilityTx(tx, new Date(), baseOrigin);
        return Boolean(row);
      }),
  };
}
