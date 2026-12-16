import type {
  FrontPageData,
  MediaSummary,
  PublicArchivesResponse,
  PublicPostDetail,
  PublicPostSummary,
} from "../../../../shared/contracts";
import { collectCategoryAncestors, collectCategorySubtreeIds } from "../../db/repositories/helpers";
import type {
  Category,
  CategoryWithCount,
  Media,
  Post,
  PostSummary,
  Repositories,
  Tag,
} from "../../db/repositories/types";
import type { PublicReadCache } from "../../providers/cache/read-cache";
import type { StorageProvider } from "../../providers/storage/types";
import type { PostAccessService, PostViewer } from "../post-access";
import { type PostScheduleState, type PublishedStats, resolvePostCacheTtlMs } from "./scheduling";

export function toMediaSummary(
  storage: Pick<StorageProvider, "getPublicUrl">,
  item: Media | undefined | null,
): MediaSummary | null {
  if (item?.status !== "ready") return null;
  return {
    id: item.id,
    url: storage.getPublicUrl(item.id),
    originalName: item.originalName,
    mimeType: item.mimeType,
    width: item.width,
    height: item.height,
  };
}

export function groupPostsByMonth<T extends { publishedAt: string }>(
  posts: readonly T[],
): { month: string; posts: T[] }[] {
  const grouped = Map.groupBy(posts, (post) => post.publishedAt.slice(0, 7));
  return Array.from(grouped, ([month, items]) => ({ month, posts: items }));
}

export interface PostQueryDeps {
  repositories: Repositories;
  storage: StorageProvider;
  readCache: PublicReadCache;
  access: PostAccessService;
  scheduleState: PostScheduleState;
  reconcileScheduledIfDue: (now?: Date) => Promise<boolean>;
}

export async function enrichPublicSummaries(
  deps: Pick<PostQueryDeps, "repositories" | "storage">,
  rows: PostSummary[],
): Promise<PublicPostSummary[]> {
  if (!rows.length) return [];
  const postIds = rows.filter((r) => !r.passwordProtected).map((r) => r.id);
  const coverIds = [
    ...new Set(rows.map((r) => r.coverMediaId).filter((id): id is string => Boolean(id))),
  ];
  const [categories, tagsMap, commentsMap, mediaMap] = await Promise.all([
    deps.repositories.taxonomy.listCategories(),
    deps.repositories.taxonomy.getTagsForPosts(postIds),
    deps.repositories.comments.countApprovedForPosts(postIds),
    deps.repositories.media.findByIds(coverIds),
  ]);
  const categoriesMap = new Map(categories.map((c) => [c.id, c]));
  return rows.map((post) => ({
    id: post.id,
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    cover: post.coverMediaId ? toMediaSummary(deps.storage, mediaMap.get(post.coverMediaId)) : null,
    category:
      !post.passwordProtected && post.categoryId
        ? (categoriesMap.get(post.categoryId) ?? null)
        : null,
    passwordProtected: post.passwordProtected,
    tags: tagsMap.get(post.id) ?? [],
    pinned: post.pinned,
    wordCount: post.wordCount,
    readingTimeMinutes: post.readingTimeMinutes,
    viewCount: post.viewCount,
    likeCount: post.likeCount,
    commentCount: commentsMap.get(post.id) ?? 0,
    publishedAt: (post.publishedAt ?? post.createdAt).toISOString(),
    updatedAt: post.updatedAt.toISOString(),
  }));
}

export async function getPublishedStats(
  deps: PostQueryDeps,
  explicitNow?: Date,
): Promise<PublishedStats> {
  const now = explicitNow ?? new Date();
  await deps.reconcileScheduledIfDue(now);
  if (explicitNow !== undefined) {
    const stats = await deps.repositories.posts.getPublishedStats(explicitNow);
    return {
      totalPosts: stats.totalPosts,
      latestPublishedAt: stats.latestPublishedAt?.toISOString() ?? null,
    };
  }
  if (deps.readCache.enabled) {
    return deps.readCache.getOrLoad(
      "posts",
      "stats",
      async () => {
        const stats = await deps.repositories.posts.getPublishedStats(now);
        return {
          totalPosts: stats.totalPosts,
          latestPublishedAt: stats.latestPublishedAt?.toISOString() ?? null,
        };
      },
      { resolveTtlMs: () => resolvePostCacheTtlMs(deps.scheduleState) },
    );
  }
  if (deps.scheduleState.publishedStatsCache) return deps.scheduleState.publishedStatsCache;
  const stats = await deps.repositories.posts.getPublishedStats(now);
  deps.scheduleState.publishedStatsCache = {
    totalPosts: stats.totalPosts,
    latestPublishedAt: stats.latestPublishedAt?.toISOString() ?? null,
  };
  return deps.scheduleState.publishedStatsCache;
}

export async function getFrontPage(
  deps: PostQueryDeps,
  { page = 1, pageSize = 4 }: { page?: number; pageSize?: number } = {},
): Promise<FrontPageData> {
  const safePageSize = Math.max(1, Math.min(24, pageSize));
  const requestedPage = Math.max(1, Math.floor(page));
  await deps.reconcileScheduledIfDue();
  const now = new Date();
  const stats = await getPublishedStats(deps);
  const recentTotal = Math.max(0, stats.totalPosts - 4);
  const totalPages = Math.max(1, Math.ceil(recentTotal / safePageSize));
  const safePage = Math.max(1, Math.min(totalPages, requestedPage));

  const [topRows, recentRows] = await Promise.all([
    deps.repositories.posts.listPublishedSummaries({
      includeLocked: true,
      now,
      limit: 4,
      offset: 0,
    }),
    recentTotal > 0
      ? deps.repositories.posts.listPublishedSummaries({
          includeLocked: true,
          now,
          limit: safePageSize,
          offset: 4 + (safePage - 1) * safePageSize,
        })
      : Promise.resolve([]),
  ]);
  const combined = await enrichPublicSummaries(deps, [...topRows, ...recentRows]);
  const topEnriched = combined.slice(0, topRows.length);
  const recent = combined.slice(topRows.length);

  return {
    lead: topEnriched[0] ?? null,
    briefs: topEnriched.slice(1),
    recent,
    pagination: { page: safePage, pageSize: safePageSize, total: recentTotal, totalPages },
    totalPosts: stats.totalPosts,
    latestPublishedAt: stats.latestPublishedAt,
  };
}

export async function getPublicArchives(deps: PostQueryDeps): Promise<PublicArchivesResponse> {
  const now = new Date();
  await deps.reconcileScheduledIfDue(now);
  const rows = await deps.repositories.posts.listPublishedSummaries({
    includeLocked: true,
    now,
    orderBy: "chronological",
  });
  return {
    groups: groupPostsByMonth(
      rows.map(({ slug, title, passwordProtected, publishedAt, createdAt }) => ({
        slug,
        title,
        passwordProtected,
        publishedAt: (publishedAt ?? createdAt).toISOString(),
      })),
    ),
  };
}

export async function listPublicByCategorySlug(
  deps: PostQueryDeps,
  slug: string,
): Promise<{
  category: CategoryWithCount;
  ancestors: Category[];
  children: CategoryWithCount[];
  posts: PublicPostSummary[];
} | null> {
  const now = new Date();
  await deps.reconcileScheduledIfDue(now);
  const allWithCounts = await deps.repositories.taxonomy.listCategoriesWithCounts({
    publishedOnly: true,
    now,
  });
  const category = allWithCounts.find((c) => c.slug === slug);
  if (!category) return null;
  const subtreeIds = collectCategorySubtreeIds(allWithCounts, category.id);
  const ancestors = collectCategoryAncestors(allWithCounts, category.id);
  const children = allWithCounts.filter((c) => c.parentId === category.id);
  const rows = await deps.repositories.posts.listPublishedSummariesByCategoryIds(subtreeIds, now);
  return { category, ancestors, children, posts: await enrichPublicSummaries(deps, rows) };
}

export async function listPublicByTagSlug(
  deps: PostQueryDeps,
  slug: string,
): Promise<{ tag: Tag; posts: PublicPostSummary[] } | null> {
  const now = new Date();
  await deps.reconcileScheduledIfDue(now);
  const tag = await deps.repositories.taxonomy.findTagBySlug(slug);
  if (!tag) return null;
  const rows = await deps.repositories.posts.listPublishedSummariesByTag(tag.id, now);
  return rows.length ? { tag, posts: await enrichPublicSummaries(deps, rows) } : null;
}

export async function listAllPublicSummaries(deps: PostQueryDeps): Promise<PublicPostSummary[]> {
  const now = new Date();
  await deps.reconcileScheduledIfDue(now);
  const rows = await deps.repositories.posts.listPublishedSummaries({ includeLocked: true, now });
  return enrichPublicSummaries(deps, rows);
}

export async function resolveBySlug(
  deps: PostQueryDeps,
  slug: string,
  viewer: PostViewer = {},
): Promise<
  | { kind: "missing" }
  | { kind: "locked"; id: string; title: string; visibility: Post["visibility"] }
  | { kind: "readable"; post: PublicPostDetail }
> {
  await deps.reconcileScheduledIfDue();
  const post = await deps.repositories.posts.findPublishedBySlug(slug);
  if (!post) return { kind: "missing" };
  const access = deps.access.resolveAccess(post, viewer);
  if (access.kind === "missing") return access;
  if (access.kind === "locked") {
    return { ...access, title: post.title, visibility: post.visibility };
  }

  const [[summary], author, neighbors] = await Promise.all([
    enrichPublicSummaries(deps, [{ ...post, passwordProtected: false }]),
    deps.repositories.admins.findById(post.authorId),
    deps.repositories.posts.findNeighbors(post.id),
  ]);
  return {
    kind: "readable",
    post: {
      ...summary!,
      visibility: post.visibility,
      passwordProtected: Boolean(post.passwordHash),
      contentHtml: post.contentHtml,
      toc: post.tocJson,
      allowComments: post.allowComments,
      authorName: author?.name ?? "Admin",
      neighbors: {
        prev: neighbors.prev ? { slug: neighbors.prev.slug, title: neighbors.prev.title } : null,
        next: neighbors.next ? { slug: neighbors.next.slug, title: neighbors.next.title } : null,
      },
    },
  };
}
