import type { PublicArticlePost } from "../../shared/contracts";
import { collectCategoryAncestors, type PostViewer } from "../core";
import { getAdmin } from "./access";
import { unlockToken } from "./post-access";
import { getRuntime } from "./runtime";

async function getDraft(slug: string): Promise<PublicArticlePost | null> {
  const runtime = await getRuntime();
  const row = await runtime.repositories.posts.findBySlug(slug);
  // A pending slug change lives only in the snapshot until publication.
  const id =
    row?.id ??
    (await runtime.posts.listAdmin({ search: slug })).posts.find((post) => post.slug === slug)?.id;
  if (!id) return null;
  const post = await runtime.posts.getAdminById(id);
  if (!post) return null;
  const draft = post.draftSnapshot;
  const rendered = await runtime.posts.renderPreview(
    draft?.contentJson ?? post.contentJson,
    draft?.title ?? post.title,
  );
  const category = draft
    ? draft.categoryId
      ? await runtime.repositories.taxonomy.findCategoryById(draft.categoryId)
      : null
    : post.category;
  return {
    id,
    title: draft?.title ?? post.title,
    excerpt: draft?.excerpt ?? post.excerpt,
    cover: draft ? post.draftCover : post.cover,
    category: category ?? null,
    tags: post.draftTags,
    publishedAt: post.publishedAt,
    readingTimeMinutes: rendered.readingTimeMinutes,
    contentHtml: rendered.html,
    toc: rendered.toc,
    neighbors: { prev: null, next: null },
  };
}

export async function getArticle(request: Request, slug: string, mode: string | null) {
  const admin = await getAdmin(request.headers, { disableRefresh: true });
  const preview: "draft" | "published" | null =
    admin && (mode === "draft" || mode === "published") ? mode : null;
  const runtime = await getRuntime();
  const viewer: PostViewer = { isAdmin: !!admin };
  let result = preview === "draft" ? null : await runtime.posts.resolveBySlug(slug, viewer);
  if (result?.kind === "locked") {
    viewer.unlockToken = unlockToken(request, result.id);
    if (viewer.unlockToken) result = await runtime.posts.resolveBySlug(slug, viewer);
    if (result.kind === "locked") return result;
  }
  const readable = result?.kind === "readable" ? result.post : null;
  const post = preview === "draft" ? await getDraft(slug) : readable;
  if (!post) return null;
  const comments = readable && !preview ? await runtime.comments.listPublic(post.id, viewer) : null;
  const needsCounts = post.tags.length > 0 && readable?.visibility !== "public";
  const taxonomy = post.category || needsCounts ? await runtime.getPublicTaxonomy() : null;
  const linkableTags = needsCounts
    ? new Set(taxonomy!.tags.filter((tag) => tag.postCount > 0).map((tag) => tag.id))
    : undefined;
  const trail = post.category
    ? [...collectCategoryAncestors(taxonomy!.categories, post.category.id), post.category]
    : [];
  return {
    kind: "readable" as const,
    restricted: !!admin || !!readable?.passwordProtected || readable?.visibility !== "public",
    noIndex: !!preview || readable?.visibility !== "public",
    post,
    preview,
    trail,
    linkableTags,
    comments,
    allowTurnstile: Boolean(
      comments !== null && readable?.allowComments && runtime.config.auth.turnstile?.siteKey,
    ),
  };
}
