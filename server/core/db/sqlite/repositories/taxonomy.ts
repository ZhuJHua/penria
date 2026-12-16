import { count, eq, getTableColumns, inArray, ne } from "drizzle-orm";
import { TaxonomyError } from "../../../errors";
import {
  enrichCategoryTree,
  slugifyTaxonomy,
  validateCategoryParent,
} from "../../repositories/helpers";
import type { Tag, TaxonomyRepository } from "../../repositories/types";
import type { PenriaDatabase } from "../client";
import { categories, posts, postTags, tags } from "../schema";
import { discoverable, ensureTagsTx, type RunSqliteTx, setPostTagsTx } from "./shared";

export function createSqliteTaxonomyRepository(
  db: PenriaDatabase,
  runTx: RunSqliteTx,
): TaxonomyRepository {
  return {
    listCategories: async () =>
      db.select().from(categories).orderBy(categories.sortOrder, categories.name).all(),
    listTags: async () => db.select().from(tags).orderBy(tags.name).all(),
    findCategoryById: async (id) => db.select().from(categories).where(eq(categories.id, id)).get(),
    findCategoryBySlug: async (slug) =>
      db.select().from(categories).where(eq(categories.slug, slug)).get(),
    findTagById: async (id) => db.select().from(tags).where(eq(tags.id, id)).get(),
    findTagBySlug: async (slug) => db.select().from(tags).where(eq(tags.slug, slug)).get(),
    listCategoriesWithCounts: async ({ publishedOnly = false, now = new Date() } = {}) => {
      const allCategories = db
        .select()
        .from(categories)
        .orderBy(categories.sortOrder, categories.name)
        .all();
      const postCondition = publishedOnly ? discoverable(now) : ne(posts.status, "deleted");
      const counts = db
        .select({ categoryId: posts.categoryId, total: count() })
        .from(posts)
        .where(postCondition)
        .groupBy(posts.categoryId)
        .all();
      const countMap = new Map<string, number>();
      for (const row of counts) {
        if (row.categoryId) countMap.set(row.categoryId, row.total);
      }
      return enrichCategoryTree(allCategories, countMap).flat;
    },
    listTagsWithCounts: async ({ publishedOnly = false, now = new Date() } = {}) => {
      const allTags = db.select().from(tags).orderBy(tags.name).all();
      const postCondition = publishedOnly ? discoverable(now) : ne(posts.status, "deleted");
      const counts = db
        .select({ tagId: postTags.tagId, total: count() })
        .from(postTags)
        .innerJoin(posts, eq(posts.id, postTags.postId))
        .where(postCondition)
        .groupBy(postTags.tagId)
        .all();
      const countMap = new Map(counts.map((row) => [row.tagId, row.total]));
      return allTags.map((tag) => ({ ...tag, postCount: countMap.get(tag.id) ?? 0 }));
    },
    createCategory: async ({ name, slug, parentId = null, description = "", sortOrder = 0 }) =>
      runTx((tx) => {
        const all = tx.select().from(categories).all();
        const targetParentId = parentId ?? null;
        validateCategoryParent(all, null, targetParentId);
        const targetSlug = slug ?? slugifyTaxonomy(name);
        if (all.some((cat) => cat.slug === targetSlug)) {
          throw new TaxonomyError("category_exists", 409, "Category already exists");
        }
        return tx
          .insert(categories)
          .values({ name, slug: targetSlug, parentId: targetParentId, description, sortOrder })
          .returning()
          .get();
      }, "immediate"),
    updateCategory: async (id, input) =>
      runTx((tx) => {
        const all = tx.select().from(categories).all();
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
        return tx
          .update(categories)
          .set({
            name: input.name ?? current.name,
            slug: nextSlug,
            parentId: nextParentId,
            description: input.description ?? current.description,
            sortOrder: input.sortOrder ?? current.sortOrder,
          })
          .where(eq(categories.id, id))
          .returning()
          .get();
      }, "immediate"),
    deleteCategory: async (id) =>
      db.delete(categories).where(eq(categories.id, id)).run().changes === 1,
    createTag: async ({ name, slug }) =>
      runTx((tx) => {
        const targetSlug = slug ?? slugifyTaxonomy(name);
        if (tx.select({ id: tags.id }).from(tags).where(eq(tags.slug, targetSlug)).limit(1).get()) {
          throw new TaxonomyError("tag_exists", 409, "Tag already exists");
        }
        return tx.insert(tags).values({ name, slug: targetSlug }).returning().get();
      }, "immediate"),
    updateTag: async (id, input) =>
      runTx((tx) => {
        const current = tx.select().from(tags).where(eq(tags.id, id)).get();
        if (!current) return undefined;
        const nextSlug = input.slug !== undefined ? input.slug : current.slug;
        if (nextSlug !== current.slug) {
          const clash = tx
            .select({ id: tags.id })
            .from(tags)
            .where(eq(tags.slug, nextSlug))
            .limit(1)
            .get();
          if (clash && clash.id !== id) {
            throw new TaxonomyError("tag_exists", 409, "Tag slug already exists");
          }
        }
        return tx
          .update(tags)
          .set({
            name: input.name ?? current.name,
            slug: nextSlug,
          })
          .where(eq(tags.id, id))
          .returning()
          .get();
      }, "immediate"),
    deleteTag: async (id) => db.delete(tags).where(eq(tags.id, id)).run().changes === 1,
    ensureCategory: async (name, slug = slugifyTaxonomy(name)) =>
      db.insert(categories).values({ name, slug }).onConflictDoNothing().returning().get() ??
      db.select().from(categories).where(eq(categories.slug, slug)).get()!,
    ensureTags: async (names) => runTx((tx) => ensureTagsTx(tx, names)),
    getPostTags: async (postId) =>
      db
        .select(getTableColumns(tags))
        .from(postTags)
        .innerJoin(tags, eq(tags.id, postTags.tagId))
        .where(eq(postTags.postId, postId))
        .orderBy(tags.name)
        .all(),
    getTagsForPosts: async (postIds) => {
      const result = new Map<string, Tag[]>();
      if (!postIds.length) return result;
      const rows = db
        .select({ postId: postTags.postId, tag: getTableColumns(tags) })
        .from(postTags)
        .innerJoin(tags, eq(tags.id, postTags.tagId))
        .where(inArray(postTags.postId, [...postIds]))
        .orderBy(tags.name)
        .all();
      for (const row of rows) {
        const list = result.get(row.postId) ?? [];
        list.push(row.tag);
        result.set(row.postId!, list);
      }
      return result;
    },
    setPostTags: async (postId, tagIds) => {
      runTx((tx) => setPostTagsTx(tx, postId, tagIds));
    },
  };
}
