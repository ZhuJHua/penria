import { asc, count, eq, getTableColumns, inArray, ne, sql } from "drizzle-orm";
import { TaxonomyError } from "../../../errors";
import {
  enrichCategoryTree,
  slugifyTaxonomy,
  validateCategoryParent,
} from "../../repositories/helpers";
import type { Tag, TaxonomyRepository } from "../../repositories/types";
import type { PenriaPostgresDatabase } from "../client";
import { categories, posts, postTags, tags } from "../schema";
import {
  discoverable,
  ensureTagsTx,
  isPgUniqueViolation,
  LOCK_TAXONOMY,
  setPostTagsTx,
} from "./shared";

export function createPostgresTaxonomyRepository(db: PenriaPostgresDatabase): TaxonomyRepository {
  return {
    listCategories: () =>
      db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name)),
    listTags: () => db.select().from(tags).orderBy(asc(tags.name)),
    findCategoryById: async (id) => {
      const [row] = await db.select().from(categories).where(eq(categories.id, id)).limit(1);
      return row;
    },
    findCategoryBySlug: async (slug) => {
      const [row] = await db.select().from(categories).where(eq(categories.slug, slug)).limit(1);
      return row;
    },
    findTagById: async (id) => {
      const [row] = await db.select().from(tags).where(eq(tags.id, id)).limit(1);
      return row;
    },
    findTagBySlug: async (slug) => {
      const [row] = await db.select().from(tags).where(eq(tags.slug, slug)).limit(1);
      return row;
    },
    listCategoriesWithCounts: async ({ publishedOnly = false, now = new Date() } = {}) => {
      const postCondition = publishedOnly ? discoverable(now) : ne(posts.status, "deleted");
      const [allCategories, counts] = await Promise.all([
        db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name)),
        db
          .select({ categoryId: posts.categoryId, total: count() })
          .from(posts)
          .where(postCondition)
          .groupBy(posts.categoryId),
      ]);
      const countMap = new Map<string, number>();
      for (const row of counts) {
        if (row.categoryId) countMap.set(row.categoryId, Number(row.total));
      }
      return enrichCategoryTree(allCategories, countMap).flat;
    },
    listTagsWithCounts: async ({ publishedOnly = false, now = new Date() } = {}) => {
      const postCondition = publishedOnly ? discoverable(now) : ne(posts.status, "deleted");
      const [allTags, counts] = await Promise.all([
        db.select().from(tags).orderBy(asc(tags.name)),
        db
          .select({ tagId: postTags.tagId, total: count() })
          .from(postTags)
          .innerJoin(posts, eq(posts.id, postTags.postId))
          .where(postCondition)
          .groupBy(postTags.tagId),
      ]);
      const countMap = new Map(counts.map((row) => [row.tagId, Number(row.total)]));
      return allTags.map((tag) => ({ ...tag, postCount: countMap.get(tag.id) ?? 0 }));
    },
    createCategory: ({ name, slug, parentId = null, description = "", sortOrder = 0 }) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_TAXONOMY})`);
        const all = await tx.select().from(categories);
        const targetParentId = parentId ?? null;
        validateCategoryParent(all, null, targetParentId);
        const targetSlug = slug ?? slugifyTaxonomy(name);
        if (all.some((cat) => cat.slug === targetSlug)) {
          throw new TaxonomyError("category_exists", 409, "Category already exists");
        }
        const [row] = await tx
          .insert(categories)
          .values({ name, slug: targetSlug, parentId: targetParentId, description, sortOrder })
          .returning();
        return row!;
      }),
    updateCategory: (id, input) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_TAXONOMY})`);
        const all = await tx.select().from(categories);
        const current = all.find((cat) => cat.id === id);
        if (!current) return undefined;
        const nextParentId =
          input.parentId !== undefined ? (input.parentId ?? null) : current.parentId;
        if (input.parentId !== undefined) {
          validateCategoryParent(all, id, nextParentId);
        }
        const nextSlug = input.slug !== undefined ? input.slug : current.slug;
        if (
          nextSlug !== current.slug &&
          all.some((cat) => cat.id !== id && cat.slug === nextSlug)
        ) {
          throw new TaxonomyError("category_exists", 409, "Category slug already exists");
        }
        const [row] = await tx
          .update(categories)
          .set({
            name: input.name ?? current.name,
            slug: nextSlug,
            parentId: nextParentId,
            description: input.description ?? current.description,
            sortOrder: input.sortOrder ?? current.sortOrder,
          })
          .where(eq(categories.id, id))
          .returning();
        return row;
      }),
    deleteCategory: (id) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_TAXONOMY})`);
        const rows = await tx
          .delete(categories)
          .where(eq(categories.id, id))
          .returning({ id: categories.id });
        return rows.length === 1;
      }),
    createTag: async ({ name, slug }) => {
      const targetSlug = slug ?? slugifyTaxonomy(name);
      try {
        const [row] = await db.insert(tags).values({ name, slug: targetSlug }).returning();
        return row!;
      } catch (error) {
        if (isPgUniqueViolation(error, "slug")) {
          throw new TaxonomyError("tag_exists", 409, "Tag already exists");
        }
        throw error;
      }
    },
    updateTag: (id, input) =>
      db.transaction(async (tx) => {
        const [current] = await tx.select().from(tags).where(eq(tags.id, id)).limit(1);
        if (!current) return undefined;
        const nextSlug = input.slug !== undefined ? input.slug : current.slug;
        try {
          const [row] = await tx
            .update(tags)
            .set({
              name: input.name ?? current.name,
              slug: nextSlug,
            })
            .where(eq(tags.id, id))
            .returning();
          return row;
        } catch (error) {
          if (isPgUniqueViolation(error, "slug")) {
            throw new TaxonomyError("tag_exists", 409, "Tag slug already exists");
          }
          throw error;
        }
      }),
    deleteTag: async (id) => {
      const rows = await db.delete(tags).where(eq(tags.id, id)).returning({ id: tags.id });
      return rows.length === 1;
    },
    ensureCategory: async (name, slug = slugifyTaxonomy(name)) => {
      const [inserted] = await db
        .insert(categories)
        .values({ name, slug })
        .onConflictDoNothing()
        .returning();
      if (inserted) return inserted;
      const [existing] = await db
        .select()
        .from(categories)
        .where(eq(categories.slug, slug))
        .limit(1);
      return existing!;
    },
    ensureTags: (names) => db.transaction((tx) => ensureTagsTx(tx, names)),
    getPostTags: (postId) =>
      db
        .select(getTableColumns(tags))
        .from(postTags)
        .innerJoin(tags, eq(tags.id, postTags.tagId))
        .where(eq(postTags.postId, postId))
        .orderBy(asc(tags.name)),
    getTagsForPosts: async (postIds) => {
      const result = new Map<string, Tag[]>();
      if (!postIds.length) return result;
      const rows = await db
        .select({ postId: postTags.postId, tag: getTableColumns(tags) })
        .from(postTags)
        .innerJoin(tags, eq(tags.id, postTags.tagId))
        .where(inArray(postTags.postId, [...new Set(postIds)]))
        .orderBy(asc(tags.name));
      for (const row of rows) {
        const list = result.get(row.postId) ?? [];
        list.push(row.tag);
        result.set(row.postId!, list);
      }
      return result;
    },
    setPostTags: async (postId, tagIds) => {
      await db.transaction((tx) => setPostTagsTx(tx, postId, tagIds));
    },
  };
}
