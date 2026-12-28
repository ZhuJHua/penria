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
  const [rendered, category] = await Promise.all([
    runtime.posts.renderPreview(draft?.contentJson ?? post.contentJson, draft?.title ?? post.title),
    draft
      ? draft.categoryId
        ? runtime.repositories.taxonomy.findCategoryById(draft.categoryId)
        : null
      : post.category,
  ]);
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
  const [admin, runtime] = await Promise.all([
    request.headers.has("cookie") ? getAdmin(request.headers, { disableRefresh: true }) : null,
    getRuntime(),
  ]);
  const preview: "draft" | "published" | null =
    admin && (mode === "draft" || mode === "published") ? mode : null;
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
  const needsCounts = post.tags.length > 0 && readable?.visibility !== "public";
  const [comments, taxonomy] = await Promise.all([
    readable && !preview
      ? runtime.comments.listPublic(post.id, viewer, { verifiedReadable: true })
      : null,
    post.category || needsCounts ? runtime.taxonomy.getPublic() : null,
  ]);
  const linkableTags = needsCounts ? new Set(taxonomy!.tags.map((tag) => tag.id)) : undefined;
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
