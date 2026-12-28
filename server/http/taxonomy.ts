import type { AdminTaxonomyResponse } from "../../shared/contracts";
import {
  createCategorySchema,
  createTagSchema,
  updateCategorySchema,
  updateTagSchema,
} from "../../shared/schema";
import { noStoreJson, parseJsonBody, withAdmin } from "./access";

export function handleAdminGetTaxonomy(request: Request): Promise<Response> {
  return withAdmin(request, async ({ runtime }) =>
    noStoreJson((await runtime.taxonomy.listAdmin()) satisfies AdminTaxonomyResponse),
  );
}

export function handleAdminCreateCategory(request: Request): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const body = await parseJsonBody(request, createCategorySchema);
    if (!body.ok) return body.response;
    const category = await runtime.taxonomy.createCategory(body.data);
    return noStoreJson({ category }, 201);
  });
}

export function handleAdminUpdateCategory(request: Request, id: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const body = await parseJsonBody(request, updateCategorySchema);
    if (!body.ok) return body.response;
    const category = await runtime.taxonomy.updateCategory(id, body.data);
    return noStoreJson({ category });
  });
}

export function handleAdminDeleteCategory(request: Request, id: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    await runtime.taxonomy.deleteCategory(id);
    return noStoreJson({ deleted: true });
  });
}

export function handleAdminCreateTag(request: Request): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const body = await parseJsonBody(request, createTagSchema);
    if (!body.ok) return body.response;
    const tag = await runtime.taxonomy.createTag(body.data);
    return noStoreJson({ tag }, 201);
  });
}

export function handleAdminUpdateTag(request: Request, id: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const body = await parseJsonBody(request, updateTagSchema);
    if (!body.ok) return body.response;
    const tag = await runtime.taxonomy.updateTag(id, body.data);
    return noStoreJson({ tag });
  });
}

export function handleAdminDeleteTag(request: Request, id: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    await runtime.taxonomy.deleteTag(id);
    return noStoreJson({ deleted: true });
  });
}
