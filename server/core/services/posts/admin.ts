import type {
  AdminPostDetail,
  AdminPostSummary,
  AdminPostsListResponse,
} from "../../../../shared/contracts";
import type { EffectivePostStatus } from "../../../../shared/schema";
import type { Post, Repositories, Tag } from "../../db/repositories/types";
import type { StorageProvider } from "../../providers/storage/types";
import { toMediaSummary } from "./queries";

function getEffectivePostStatus(
  post: Pick<Post, "status" | "publishedAt">,
  now = new Date(),
): EffectivePostStatus {
  if (post.status === "published" && post.publishedAt && post.publishedAt > now) {
    return "scheduled";
  }
  return post.status;
}

export interface AdminPostDeps {
  repositories: Repositories;
  storage: StorageProvider;
}

/** Resolves tag IDs in order, dropping tags that no longer exist. */
export function pickTags(allTags: readonly Tag[], ids: readonly string[]): Tag[] {
  const tagsById = new Map(allTags.map((tag) => [tag.id, tag]));
  return ids.map((id) => tagsById.get(id)).filter((tag): tag is Tag => Boolean(tag));
}

export async function toAdminDetail(deps: AdminPostDeps, post: Post): Promise<AdminPostDetail> {
  const snapshot = post.draftSnapshotJson;
  const mediaIds = [post.coverMediaId, snapshot?.coverMediaId].filter((id): id is string =>
    Boolean(id),
  );
  const [liveTags, category, mediaMap, allTags] = await Promise.all([
    deps.repositories.taxonomy.getPostTags(post.id),
    post.categoryId
      ? deps.repositories.taxonomy.findCategoryById(post.categoryId)
      : Promise.resolve(undefined),
    deps.repositories.media.findByIds(mediaIds),
    snapshot ? deps.repositories.taxonomy.listTags() : Promise.resolve([]),
  ]);
  const cover = post.coverMediaId
    ? toMediaSummary(deps.storage, mediaMap.get(post.coverMediaId))
    : null;
  const draftCover = snapshot?.coverMediaId
    ? toMediaSummary(deps.storage, mediaMap.get(snapshot.coverMediaId))
    : null;
  const draftTags = snapshot ? pickTags(allTags, snapshot.tagIds) : liveTags;

  return {
    id: post.id,
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    status: post.status,
    effectiveStatus: getEffectivePostStatus(post),
    hasUnpublishedChanges: post.status === "published" && snapshot !== null,
    visibility: post.visibility,
    passwordProtected: Boolean(post.passwordHash),
    draftPasswordProtected: Boolean(snapshot ? post.draftPasswordHash : post.passwordHash),
    draftConflict:
      snapshot !== null && post.draftBaseVersion !== null && post.draftBaseVersion !== post.version,
    pinned: post.pinned,
    allowComments: post.allowComments,
    coverMediaId: post.coverMediaId,
    cover,
    categoryId: post.categoryId,
    category: category ?? null,
    tagIds: liveTags.map((t) => t.id),
    tags: liveTags,
    contentJson: post.contentJson,
    contentHtml: post.contentHtml,
    toc: post.tocJson,
    draftSnapshot: snapshot,
    draftCover,
    draftTags,
    version: post.version,
    draftVersion: post.draftVersion,
    draftBaseVersion: post.draftBaseVersion,
    wordCount: post.wordCount,
    readingTimeMinutes: post.readingTimeMinutes,
    viewCount: post.viewCount,
    likeCount: post.likeCount,
    publishedAt: post.publishedAt?.toISOString() ?? null,
    createdAt: post.createdAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
    draftUpdatedAt: post.draftUpdatedAt?.toISOString() ?? null,
  };
}

export async function getAdminById(
  deps: AdminPostDeps,
  id: string,
): Promise<AdminPostDetail | null> {
  const post = await deps.repositories.posts.findById(id);
  if (!post || post.status === "deleted") return null;
  return toAdminDetail(deps, post);
}

export async function listAdminPosts(
  deps: AdminPostDeps,
  {
    status = "all",
    search = "",
  }: {
    status?: "all" | "published" | "draft" | "scheduled" | "archived";
    search?: string;
  } = {},
): Promise<AdminPostsListResponse> {
  const now = new Date();
  const [counts, { rows }] = await Promise.all([
    deps.repositories.posts.countAdminByStatus(now),
    deps.repositories.posts.listAdminSummaries({ status, search, now }),
  ]);

  const postIds = rows.map((p) => p.id);
  const [categories, tagsMap, commentsMap] = postIds.length
    ? await Promise.all([
        deps.repositories.taxonomy.listCategories(),
        deps.repositories.taxonomy.getTagsForPosts(postIds),
        deps.repositories.comments.countApprovedForPosts(postIds),
      ])
    : [[], new Map<string, Tag[]>(), new Map<string, number>()];
  const categoriesMap = new Map(categories.map((c) => [c.id, c]));

  const summaries: AdminPostSummary[] = rows.map((post) => {
    const effectiveStatus = getEffectivePostStatus(post, now);
    const displayTitle = post.draftTitle?.trim() || post.title;
    const displaySlug = post.draftSlug?.trim() || post.slug;
    const displayCategoryId = post.hasDraft ? post.draftCategoryId : post.categoryId;
    const category = displayCategoryId ? (categoriesMap.get(displayCategoryId) ?? null) : null;
    const draftVisibility = post.draftVisibility ?? post.visibility;

    return {
      id: post.id,
      visibility: post.visibility,
      passwordProtected: Boolean(post.passwordHash),
      draftVisibility,
      draftPasswordProtected: Boolean(post.hasDraft ? post.draftPasswordHash : post.passwordHash),
      hasProtectionChanges:
        post.hasDraft &&
        (draftVisibility !== post.visibility || post.draftPasswordHash !== post.passwordHash),
      slug: displaySlug,
      liveSlug: effectiveStatus === "published" ? post.slug : null,
      title: displayTitle,
      excerpt: post.draftExcerpt ?? post.excerpt,
      status: post.status,
      effectiveStatus,
      hasUnpublishedChanges: post.status === "published" && post.hasDraft,
      pinned: post.pinned,
      allowComments: post.draftAllowComments ?? post.allowComments,
      category,
      tags: tagsMap.get(post.id) ?? [],
      publishedAt: post.publishedAt?.toISOString() ?? null,
      updatedAt: post.updatedAt.toISOString(),
      draftUpdatedAt: post.draftUpdatedAt?.toISOString() ?? null,
      version: post.version,
      draftVersion: post.draftVersion,
      wordCount: post.wordCount,
      readingTimeMinutes: post.readingTimeMinutes,
      viewCount: post.viewCount,
      likeCount: post.likeCount,
      commentCount: commentsMap.get(post.id) ?? 0,
    };
  });

  return { posts: summaries, counts };
}
