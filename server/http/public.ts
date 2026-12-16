import type {
  PublicArchivesResponse,
  PublicCategoriesResponse,
  PublicCategoryDetailResponse,
  PublicHomeResponse,
  PublicMomentsResponse,
  PublicPageResponse,
  PublicPostResponse,
  PublicTagDetailResponse,
} from "../../shared/contracts";
import { momentQuerySchema, pageSlugSchema } from "../../shared/schema";
import { hasMermaidDiagram, hasRenderedMath } from "../renderer";
import { getAdmin, jsonError, noStoreJson } from "./access";
import { getArticle } from "./article";
import { getPageData } from "./page";
import {
  getArchiveData,
  getCategoryPageData,
  getFrontPageData,
  getPublicSiteStats,
  getTagPageData,
} from "./posts";
import { getRuntime } from "./runtime";
import { getPublicTaxonomy } from "./taxonomy";

export async function handlePublicSite(request: Request): Promise<Response> {
  const page = await getPageData(request);
  return noStoreJson(page);
}

export async function handlePublicHome(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const raw = Number(url.searchParams.get("page"));
  const current = Number.isSafeInteger(raw) && raw > 1 ? raw : 1;
  const [front, taxonomy, stats] = await Promise.all([
    getFrontPageData(current),
    getPublicTaxonomy(),
    getPublicSiteStats(),
  ]);
  return noStoreJson({ front, taxonomy, stats } satisfies PublicHomeResponse);
}

export async function handlePublicPost(request: Request, slug: string): Promise<Response> {
  const url = new URL(request.url);
  const mode = url.searchParams.get("preview");
  const data = await getArticle(request, slug, mode);
  if (!data) return jsonError("not_found", 404);
  const extraHeaders: Record<string, string> = {};
  if (mode || data.kind === "locked" || data.noIndex) {
    extraHeaders["X-Robots-Tag"] = "noindex";
  }
  if (data.kind === "locked") {
    return noStoreJson(data satisfies PublicPostResponse, 200, extraHeaders);
  }
  const { linkableTags, ...rest } = data;
  return noStoreJson(
    {
      ...rest,
      linkableTagIds: linkableTags ? [...linkableTags] : null,
      hasMath: hasRenderedMath(data.post.contentHtml),
      hasMermaid: hasMermaidDiagram(data.post.contentHtml),
    } satisfies PublicPostResponse,
    200,
    extraHeaders,
  );
}

export async function handlePublicPage(request: Request, slug: string): Promise<Response> {
  if (!pageSlugSchema.safeParse(slug).success) return jsonError("not_found", 404);
  const runtime = await getRuntime();
  const url = new URL(request.url);
  const preview =
    url.searchParams.get("preview") === "draft" &&
    !!(await getAdmin(request.headers, { disableRefresh: true }));
  const rawDoc = preview
    ? await runtime.repositories.pages.getBySlug(slug)
    : await runtime.pages.getPublicBySlug(slug);
  if (!rawDoc) return jsonError("not_found", 404);
  const page =
    "createdAt" in rawDoc
      ? {
          id: rawDoc.id,
          slug: rawDoc.slug,
          title: rawDoc.title,
          contentHtml: rawDoc.contentHtml,
          tocJson: rawDoc.tocJson,
          allowComments: rawDoc.allowComments,
          publishedAt: rawDoc.publishedAt?.toISOString() ?? null,
          updatedAt: rawDoc.updatedAt.toISOString(),
        }
      : rawDoc;
  const comments =
    page.allowComments && !preview
      ? await runtime.comments.listPublic({ kind: "page", id: page.id })
      : null;
  return noStoreJson(
    {
      page,
      comments,
      preview,
      noIndex: preview,
      hasMath: hasRenderedMath(page.contentHtml),
      hasMermaid: hasMermaidDiagram(page.contentHtml),
      allowTurnstile: Boolean(comments && runtime.config.auth.turnstile?.siteKey),
    } satisfies PublicPageResponse,
    200,
    preview ? { "X-Robots-Tag": "noindex" } : undefined,
  );
}

export async function handlePublicArchives(): Promise<Response> {
  return noStoreJson((await getArchiveData()) satisfies PublicArchivesResponse);
}

export async function handlePublicCategories(): Promise<Response> {
  const runtime = await getRuntime();
  const [taxonomy, posts] = await Promise.all([
    getPublicTaxonomy(),
    runtime.posts.listAllPublicSummaries(),
  ]);
  return noStoreJson({ taxonomy, posts } satisfies PublicCategoriesResponse);
}

export async function handlePublicCategory(slug: string): Promise<Response> {
  const data = await getCategoryPageData(slug);
  if (!data) return jsonError("not_found", 404);
  return noStoreJson(data satisfies PublicCategoryDetailResponse);
}

export async function handlePublicTag(slug: string): Promise<Response> {
  const data = await getTagPageData(slug);
  if (!data) return jsonError("not_found", 404);
  return noStoreJson(data satisfies PublicTagDetailResponse);
}

function buildMomentsHref(page: number, tag?: string) {
  const query = new URLSearchParams();
  if (tag) query.set("tag", tag);
  if (page > 1) query.set("page", String(page));
  return `/moments${query.size ? `?${query}` : ""}`;
}

export async function handlePublicMoments(request: Request): Promise<Response> {
  const runtime = await getRuntime();
  const admin = request.headers.has("cookie")
    ? await getAdmin(request.headers, { disableRefresh: true })
    : null;
  const params = new URL(request.url).searchParams;
  const tag = momentQuerySchema.shape.tag.safeParse(params.get("tag")).data;
  const current = momentQuerySchema.shape.page.safeParse(params.get("page") ?? undefined).data;
  if (current === undefined) {
    return noStoreJson({
      items: [],
      hasNext: false,
      tags: [],
      page: 1,
      tag: tag ?? null,
      redirectTo: buildMomentsHref(1, tag),
    } satisfies PublicMomentsResponse);
  }
  const [{ items, hasNext }, tags] = await Promise.all([
    runtime.moments.listPublic({ tag, page: current, pageSize: 20 }, { isAdmin: !!admin }),
    runtime.moments.listDistinctPublicTags(),
  ]);
  const redirectTo = current > 1 && !items.length ? buildMomentsHref(1, tag) : null;
  return noStoreJson({
    items,
    hasNext,
    tags,
    page: current,
    tag: tag ?? null,
    redirectTo,
  } satisfies PublicMomentsResponse);
}
