import type { AdminTaxonomyResponse } from "../../shared/contracts";
import {
  createCategorySchema,
  createTagSchema,
  updateCategorySchema,
  updateTagSchema,
} from "../../shared/schema";
import { buildCategoryTree, type PenriaRuntime, slugifyTaxonomy, TaxonomyError } from "../core";
import { jsonError, noStoreJson, parseJsonBody, withAdmin } from "./access";
import { getRuntime } from "./runtime";

function mutateTaxonomy(
  request: Request,
  run: (runtime: PenriaRuntime) => Promise<Response>,
): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    try {
      const response = await run(runtime);
      if (response.ok) await runtime.invalidatePublicCache("taxonomy", "posts");
      return response;
    } catch (error) {
      if (error instanceof TaxonomyError) {
        return jsonError(error.code, error.status, error.message);
      }
      throw error;
    }
  });
}

export async function getPublicTaxonomy() {
  const runtime = await getRuntime();
  return runtime.getPublicTaxonomy();
}

export function handleAdminGetTaxonomy(request: Request): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const [categories, tags] = await Promise.all([
      runtime.repositories.taxonomy.listCategoriesWithCounts({ publishedOnly: false }),
      runtime.repositories.taxonomy.listTagsWithCounts({ publishedOnly: false }),
    ]);
    return noStoreJson({
      categories,
      categoryTree: buildCategoryTree(categories),
      tags,
    } satisfies AdminTaxonomyResponse);
  });
}

export function handleAdminCreateCategory(request: Request): Promise<Response> {
  return mutateTaxonomy(request, async (runtime) => {
    const body = await parseJsonBody(request, createCategorySchema);
    if (!body.ok) return body.response;
    const slug = body.data.slug ?? slugifyTaxonomy(body.data.name);
    const category = await runtime.repositories.taxonomy.createCategory({ ...body.data, slug });
    return noStoreJson({ category }, 201);
  });
}

export function handleAdminUpdateCategory(request: Request, id: string): Promise<Response> {
  return mutateTaxonomy(request, async (runtime) => {
    const body = await parseJsonBody(request, updateCategorySchema);
    if (!body.ok) return body.response;
    const category = await runtime.repositories.taxonomy.updateCategory(id, body.data);
    return category ? noStoreJson({ category }) : jsonError("not_found", 404, "Category not found");
  });
}

export function handleAdminDeleteCategory(request: Request, id: string): Promise<Response> {
  return mutateTaxonomy(request, async (runtime) => {
    const deleted = await runtime.repositories.taxonomy.deleteCategory(id);
    return deleted
      ? noStoreJson({ deleted: true })
      : jsonError("not_found", 404, "Category not found");
  });
}

export function handleAdminCreateTag(request: Request): Promise<Response> {
  return mutateTaxonomy(request, async (runtime) => {
    const body = await parseJsonBody(request, createTagSchema);
    if (!body.ok) return body.response;
    const slug = body.data.slug ?? slugifyTaxonomy(body.data.name);
    const tag = await runtime.repositories.taxonomy.createTag({ ...body.data, slug });
    return noStoreJson({ tag }, 201);
  });
}

export function handleAdminUpdateTag(request: Request, id: string): Promise<Response> {
  return mutateTaxonomy(request, async (runtime) => {
    const body = await parseJsonBody(request, updateTagSchema);
    if (!body.ok) return body.response;
    const tag = await runtime.repositories.taxonomy.updateTag(id, body.data);
    return tag ? noStoreJson({ tag }) : jsonError("not_found", 404, "Tag not found");
  });
}

export function handleAdminDeleteTag(request: Request, id: string): Promise<Response> {
  return mutateTaxonomy(request, async (runtime) => {
    const deleted = await runtime.repositories.taxonomy.deleteTag(id);
    return deleted ? noStoreJson({ deleted: true }) : jsonError("not_found", 404, "Tag not found");
  });
}
