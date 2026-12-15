import { createHash, randomBytes } from "node:crypto";
import { RENDERER_VERSION, renderDocument } from "@penria/editor/renderer";
import { extractDiaryLinkIds, extractLeadHeading, plainText } from "@penria/editor/schema";
import {
  type CreatePostInput,
  createPostSchema,
  type DiscardDraftInput,
  type DraftSnapshot,
  discardDraftSchema,
  type EffectivePostStatus,
  type PublishPostInput,
  publishPostSchema,
  type TiptapDoc,
  type TocItem,
  type UpdatePostDraftInput,
  updatePostDraftSchema,
  type WithdrawPostInput,
} from "@penria/schema";
import {
  autoExcerpt,
  collectCategoryAncestors,
  collectCategorySubtreeIds,
  countWords,
  graphemeSlice,
} from "../db/repositories/helpers";
import type {
  Category,
  CategoryWithCount,
  Media,
  Post,
  PostProtectionSummary,
  PostSearchSummary,
  PostSummary,
  Repositories,
  Tag,
} from "../db/repositories/types";
import { PostError } from "../errors";
import { NOOP_PUBLIC_READ_CACHE, type PublicReadCache } from "../providers/cache/read-cache";
import type { SearchProvider } from "../providers/search/types";
import type { StorageProvider } from "../providers/storage/types";
import { hashPostPassword, isIndexable, PostAccessService, type PostViewer } from "./post-access";

export { PostError };

export const EMPTY_TIPTAP_DOC: TiptapDoc = {
  type: "doc",
  attrs: { v: 3 },
  content: [{ type: "paragraph" }],
};

export interface MediaSummary {
  id: string;
  url: string;
  originalName: string;
  mimeType: string;
  width: number | null;
  height: number | null;
}

export interface PublicPostSummary {
  passwordProtected: boolean;
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  cover: MediaSummary | null;
  category: Category | null;
  tags: Tag[];
  pinned: boolean;
  wordCount: number;
  readingTimeMinutes: number;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  publishedAt: string | null;
  updatedAt: string;
}

export interface PublicPostDetail extends PublicPostSummary {
  visibility: Post["visibility"];
  contentHtml: string;
  toc: TocItem[];
  allowComments: boolean;
  authorName: string;
  neighbors: {
    prev: { slug: string; title: string } | null;
    next: { slug: string; title: string } | null;
  };
}

export interface FrontPageData {
  lead: PublicPostSummary | null;
  briefs: PublicPostSummary[];
  recent: PublicPostSummary[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  totalPosts: number;
  latestPublishedAt: string | null;
}

export interface ArchiveGroup {
  month: string;
  posts: {
    id: string;
    slug: string;
    title: string;
    category: Category | null;
    publishedAt: string;
    readingTimeMinutes: number;
  }[];
}

export interface AdminPostSummary extends PostProtectionSummary {
  id: string;
  slug: string;
  liveSlug: string | null;
  title: string;
  excerpt: string;
  status: Post["status"];
  effectiveStatus: EffectivePostStatus;
  hasUnpublishedChanges: boolean;
  pinned: boolean;
  allowComments: boolean;
  category: Category | null;
  tags: Tag[];
  publishedAt: string | null;
  updatedAt: string;
  draftUpdatedAt: string | null;
  version: number;
  draftVersion: number;
  wordCount: number;
  readingTimeMinutes: number;
  viewCount: number;
  likeCount: number;
  commentCount: number;
}

export interface AdminPostDetail {
  visibility: Post["visibility"];
  passwordProtected: boolean;
  draftPasswordProtected: boolean;
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  status: Post["status"];
  effectiveStatus: EffectivePostStatus;
  hasUnpublishedChanges: boolean;
  draftConflict: boolean;
  pinned: boolean;
  allowComments: boolean;
  coverMediaId: string | null;
  cover: MediaSummary | null;
  categoryId: string | null;
  category: Category | null;
  tagIds: string[];
  tags: Tag[];
  contentJson: TiptapDoc;
  contentHtml: string;
  toc: TocItem[];
  draftSnapshot: DraftSnapshot | null;
  draftCover: MediaSummary | null;
  draftTags: Tag[];
  version: number;
  draftVersion: number;
  draftBaseVersion: number | null;
  wordCount: number;
  readingTimeMinutes: number;
  viewCount: number;
  likeCount: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  draftUpdatedAt: string | null;
}

export function getEffectivePostStatus(
  post: Pick<Post, "status" | "publishedAt">,
  now = new Date(),
): EffectivePostStatus {
  if (post.status === "published" && post.publishedAt && post.publishedAt > now) {
    return "scheduled";
  }
  return post.status;
}

async function passwordChange(password: string | null | undefined) {
  return password == null ? password : hashPostPassword(password);
}

export type DiscardDraftResult = { deleted: true } | { deleted: false; post: AdminPostDetail };

export class PostService {
  // undefined = uninitialized; null = no future scheduled posts; number = earliest future publishedAt ms
  private nextScheduledAt: number | null | undefined = undefined;
  private publishedStatsCache: { totalPosts: number; latestPublishedAt: string | null } | null =
    null;

  constructor(
    private readonly repositories: Repositories,
    private readonly storage: StorageProvider,
    private readonly search: SearchProvider,
    private readonly baseOrigin?: string,
    initialScheduledBaseline?: Date,
    private readonly readCache: PublicReadCache = NOOP_PUBLIC_READ_CACHE,
    readonly access = new PostAccessService(
      repositories.posts,
      randomBytes(32).toString("hex"),
      baseOrigin,
    ),
  ) {
    if (initialScheduledBaseline) {
      this.nextScheduledAt = initialScheduledBaseline.getTime();
    }
  }

  private resolvePostCacheTtlMs(): number {
    if (typeof this.nextScheduledAt === "number") {
      const remaining = this.nextScheduledAt - Date.now();
      return remaining > 0 ? Math.min(300_000, Math.max(1_000, remaining)) : 0;
    }
    return 300_000;
  }

  getPublicCacheTtlMs(): number {
    return this.resolvePostCacheTtlMs();
  }

  private updateNextScheduled(next: Date | null, nowMs: number) {
    // Keep any already-due reconciliation window intact until reconcileScheduledIfDue flushes it.
    if (typeof this.nextScheduledAt === "number" && this.nextScheduledAt <= nowMs) {
      return;
    }
    this.nextScheduledAt = next ? next.getTime() : null;
  }

  private toMediaSummary(item: Media | undefined | null): MediaSummary | null {
    if (item?.status !== "ready") return null;
    return {
      id: item.id,
      url: this.storage.getPublicUrl(item.id),
      originalName: item.originalName,
      mimeType: item.mimeType,
      width: item.width,
      height: item.height,
    };
  }

  private searchQueue = Promise.resolve();

  syncSearch({
    postId,
    reindex = false,
    now,
  }: {
    postId?: string;
    reindex?: boolean;
    now?: Date;
  } = {}) {
    const task = this.searchQueue.then(async () => {
      if (reindex)
        await this.search.reindexAll(() => this.repositories.posts.listSearchDocuments());
      const events = await this.repositories.posts.pendingSearch(100, postId);
      if (!events.length) return;
      // The outbox stores IDs only. Re-read the current row even when replaying an older event.
      for (const id of new Set(events.map((event) => event.postId))) {
        const row = await this.repositories.posts.findById(id);
        // A rebuild can span publication. Never move behind the scheduler's release time.
        const checkedAt = new Date(Math.max(Date.now(), now?.getTime() ?? 0));
        if (row && isIndexable(row, checkedAt)) {
          await this.search.upsert({
            id,
            title: row.title,
            excerpt: row.excerpt,
            contentText: row.contentText,
          });
        } else await this.search.remove(id);
      }
      await this.repositories.posts.finishSearch(events.map((event) => event.id));
    });
    this.searchQueue = task.catch((error) =>
      console.warn("Search sync failed, queued for retry", error),
    );
    return this.searchQueue;
  }

  async rerenderOutdatedDocuments(batchSize = 25) {
    if (!Number.isSafeInteger(batchSize) || batchSize < 1)
      throw new RangeError("Expected a positive batch size");
    let count = 0;
    for (const repo of [this.repositories.posts, this.repositories.pages]) {
      let after: string | undefined;
      for (;;) {
        const rows = await repo.listOutdated(RENDERER_VERSION, batchSize, after);
        for (const row of rows) {
          const rendered = await this.renderForStorage(row.contentJson, row.title);
          if (await repo.storeRender(row.id, row.version, rendered)) count++;
        }
        if (rows.length < batchSize) break;
        after = rows.at(-1)!.id;
      }
    }
    if (count) await this.readCache.invalidate("posts", "pages");
    return count;
  }

  private async renderForStorage(doc: TiptapDoc, title: string) {
    const diaryIds = extractDiaryLinkIds(doc);
    const diarySlugMap = diaryIds.length
      ? await this.repositories.posts.findPublishedSlugsBySource("moodiary", diaryIds)
      : new Map<string, string>();
    return renderDocument(doc, {
      stripLeadingH1Title: title,
      resolveMediaUrl: (mediaId) => this.storage.getPublicUrl(mediaId),
      resolveDiaryLink: (sourceId) => diarySlugMap.get(sourceId) ?? null,
    });
  }

  // Zero DB queries when no scheduled post is due; activates media & search as soon as publishedAt passes.
  async reconcileScheduledIfDue(now = new Date()): Promise<boolean> {
    const nowMs = now.getTime();
    if (this.nextScheduledAt === undefined) {
      const { nextScheduledAt } = await this.repositories.posts.reconcileScheduledAtomic({
        now,
        baseOrigin: this.baseOrigin,
      });
      this.nextScheduledAt = nextScheduledAt ? nextScheduledAt.getTime() : null;
      this.publishedStatsCache = null;
      return true;
    }
    if (this.nextScheduledAt === null || nowMs < this.nextScheduledAt) {
      return false;
    }

    const dueSince = new Date(this.nextScheduledAt);
    const { newlyLive, nextScheduledAt } = await this.repositories.posts.reconcileScheduledAtomic({
      now,
      dueSince,
      baseOrigin: this.baseOrigin,
    });

    this.nextScheduledAt = nextScheduledAt ? nextScheduledAt.getTime() : null;
    this.publishedStatsCache = null;
    await this.readCache.invalidate("posts", "taxonomy");
    if (newlyLive.length) await this.syncSearch({ now });
    return true;
  }

  private async enrichPublicSummaries(rows: PostSummary[]): Promise<PublicPostSummary[]> {
    if (!rows.length) return [];
    const postIds = rows.filter((r) => !r.passwordProtected).map((r) => r.id);
    const coverIds = [
      ...new Set(rows.map((r) => r.coverMediaId).filter((id): id is string => Boolean(id))),
    ];
    const [categories, tagsMap, commentsMap, mediaMap] = await Promise.all([
      this.repositories.taxonomy.listCategories(),
      this.repositories.taxonomy.getTagsForPosts(postIds),
      this.repositories.comments.countApprovedForPosts(postIds),
      this.repositories.media.findByIds(coverIds),
    ]);
    const categoriesMap = new Map(categories.map((c) => [c.id, c]));
    return rows.map((post) => ({
      id: post.id,
      slug: post.slug,
      title: post.title,
      excerpt: post.excerpt,
      cover: post.coverMediaId ? this.toMediaSummary(mediaMap.get(post.coverMediaId)) : null,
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

  async getPublishedStats(
    explicitNow?: Date,
  ): Promise<{ totalPosts: number; latestPublishedAt: string | null }> {
    const now = explicitNow ?? new Date();
    await this.reconcileScheduledIfDue(now);
    if (explicitNow !== undefined) {
      const stats = await this.repositories.posts.getPublishedStats(explicitNow);
      return {
        totalPosts: stats.totalPosts,
        latestPublishedAt: stats.latestPublishedAt?.toISOString() ?? null,
      };
    }
    if (this.readCache.enabled) {
      return this.readCache.getOrLoad(
        "posts",
        "stats",
        async () => {
          const stats = await this.repositories.posts.getPublishedStats(now);
          return {
            totalPosts: stats.totalPosts,
            latestPublishedAt: stats.latestPublishedAt?.toISOString() ?? null,
          };
        },
        { resolveTtlMs: () => this.resolvePostCacheTtlMs() },
      );
    }
    if (this.publishedStatsCache) return this.publishedStatsCache;
    const stats = await this.repositories.posts.getPublishedStats(now);
    this.publishedStatsCache = {
      totalPosts: stats.totalPosts,
      latestPublishedAt: stats.latestPublishedAt?.toISOString() ?? null,
    };
    return this.publishedStatsCache;
  }

  async getFrontPage({
    page = 1,
    pageSize = 4,
  }: {
    page?: number;
    pageSize?: number;
  } = {}): Promise<FrontPageData> {
    const safePageSize = Math.max(1, Math.min(24, pageSize));
    const requestedPage = Math.max(1, Math.floor(page));
    await this.reconcileScheduledIfDue();
    const now = new Date();
    const stats = await this.getPublishedStats();
    const recentTotal = Math.max(0, stats.totalPosts - 4);
    const totalPages = Math.max(1, Math.ceil(recentTotal / safePageSize));
    const safePage = Math.max(1, Math.min(totalPages, requestedPage));

    const [topRows, recentRows] = await Promise.all([
      this.repositories.posts.listPublishedSummaries({
        includeLocked: true,
        now,
        limit: 4,
        offset: 0,
      }),
      recentTotal > 0
        ? this.repositories.posts.listPublishedSummaries({
            includeLocked: true,
            now,
            limit: safePageSize,
            offset: 4 + (safePage - 1) * safePageSize,
          })
        : Promise.resolve([]),
    ]);
    const combined = await this.enrichPublicSummaries([...topRows, ...recentRows]);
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

  async getArchive(): Promise<ArchiveGroup[]> {
    const now = new Date();
    await this.reconcileScheduledIfDue(now);
    const [chronological, categories] = await Promise.all([
      this.repositories.posts.listPublishedSummaries({
        includeLocked: true,
        now,
        orderBy: "chronological",
      }),
      this.repositories.taxonomy.listCategories(),
    ]);
    const categoriesMap = new Map(categories.map((c) => [c.id, c]));
    const groups = new Map<string, ArchiveGroup>();
    for (const post of chronological) {
      const date = (post.publishedAt ?? post.createdAt).toISOString();
      const month = date.slice(0, 7);
      let group = groups.get(month);
      if (!group) {
        group = { month, posts: [] };
        groups.set(month, group);
      }
      group.posts.push({
        id: post.id,
        slug: post.slug,
        title: post.title,
        category:
          !post.passwordProtected && post.categoryId
            ? (categoriesMap.get(post.categoryId) ?? null)
            : null,
        publishedAt: date,
        readingTimeMinutes: post.readingTimeMinutes,
      });
    }
    return [...groups.values()];
  }

  async listPublicByCategorySlug(slug: string): Promise<{
    category: CategoryWithCount;
    ancestors: Category[];
    children: CategoryWithCount[];
    posts: PublicPostSummary[];
  } | null> {
    const now = new Date();
    await this.reconcileScheduledIfDue(now);
    const allWithCounts = await this.repositories.taxonomy.listCategoriesWithCounts({
      publishedOnly: true,
      now,
    });
    const category = allWithCounts.find((c) => c.slug === slug);
    if (!category) return null;
    const subtreeIds = collectCategorySubtreeIds(allWithCounts, category.id);
    const ancestors = collectCategoryAncestors(allWithCounts, category.id);
    const children = allWithCounts.filter((c) => c.parentId === category.id);
    const rows = await this.repositories.posts.listPublishedSummariesByCategoryIds(subtreeIds, now);
    return { category, ancestors, children, posts: await this.enrichPublicSummaries(rows) };
  }

  async listPublicByTagSlug(
    slug: string,
  ): Promise<{ tag: Tag; posts: PublicPostSummary[] } | null> {
    const now = new Date();
    await this.reconcileScheduledIfDue(now);
    const tag = await this.repositories.taxonomy.findTagBySlug(slug);
    if (!tag) return null;
    const rows = await this.repositories.posts.listPublishedSummariesByTag(tag.id, now);
    return rows.length ? { tag, posts: await this.enrichPublicSummaries(rows) } : null;
  }

  async listAllPublicSummaries(): Promise<PublicPostSummary[]> {
    const now = new Date();
    await this.reconcileScheduledIfDue(now);
    const rows = await this.repositories.posts.listPublishedSummaries({ includeLocked: true, now });
    return this.enrichPublicSummaries(rows);
  }

  async getPublicBySlug(slug: string, viewer: PostViewer = {}): Promise<PublicPostDetail | null> {
    const result = await this.resolveBySlug(slug, viewer);
    return result.kind === "readable" ? result.post : null;
  }

  async resolveBySlug(
    slug: string,
    viewer: PostViewer = {},
  ): Promise<
    | { kind: "missing" }
    | { kind: "locked"; id: string; title: string; visibility: Post["visibility"] }
    | { kind: "readable"; post: PublicPostDetail }
  > {
    await this.reconcileScheduledIfDue();
    const post = await this.repositories.posts.findPublishedBySlug(slug);
    if (!post) return { kind: "missing" };
    const access = this.access.resolveAccess(post, viewer);
    if (access.kind === "missing") return access;
    if (access.kind === "locked")
      return { ...access, title: post.title, visibility: post.visibility };

    const [[summary], author, neighbors] = await Promise.all([
      this.enrichPublicSummaries([{ ...post, passwordProtected: false }]),
      this.repositories.admins.findById(post.authorId),
      this.repositories.posts.findNeighbors(post.id),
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

  async searchPublic(
    query: string,
    limit = 20,
  ): Promise<{
    query: string;
    results: (PublicPostSummary & { snippet: string })[];
  }> {
    const now = new Date();
    await this.reconcileScheduledIfDue(now);
    const trimmed = query.trim().slice(0, 200);
    if (!trimmed) return { query: "", results: [] };
    const safeLimit = Math.max(1, Math.min(50, limit));
    // Over-fetch slightly so unpublished/locked IDs filtered below don't truncate results.
    const rankedIds = await this.search.search(trimmed, Math.min(100, safeLimit * 2));
    if (!rankedIds.length) return { query: trimmed, results: [] };
    const liveRows = await this.repositories.posts.findPublishedSummariesByIds(rankedIds, now);
    const liveById = new Map(liveRows.map((row) => [row.id, row]));
    const ordered = rankedIds
      .map((id) => liveById.get(id))
      .filter((row): row is PostSearchSummary => Boolean(row))
      .slice(0, safeLimit);
    if (!ordered.length) return { query: trimmed, results: [] };
    const summaries = await this.enrichPublicSummaries(ordered);
    const terms = [...new Set(trimmed.toLocaleLowerCase().split(/\s+/).filter(Boolean))].slice(
      0,
      16,
    );
    return {
      query: trimmed,
      results: summaries.map((summary, i) => ({
        ...summary,
        snippet: buildSnippet(ordered[i]!.excerpt, ordered[i]!.contentText, terms),
      })),
    };
  }

  private async toAdminDetail(post: Post): Promise<AdminPostDetail> {
    const snapshot = post.draftSnapshotJson;
    const mediaIds = [post.coverMediaId, snapshot?.coverMediaId].filter((id): id is string =>
      Boolean(id),
    );
    const [liveTags, category, mediaMap, allTags] = await Promise.all([
      this.repositories.taxonomy.getPostTags(post.id),
      post.categoryId
        ? this.repositories.taxonomy.findCategoryById(post.categoryId)
        : Promise.resolve(undefined),
      this.repositories.media.findByIds(mediaIds),
      snapshot ? this.repositories.taxonomy.listTags() : Promise.resolve([]),
    ]);
    const cover = post.coverMediaId ? this.toMediaSummary(mediaMap.get(post.coverMediaId)) : null;
    const draftCover = snapshot?.coverMediaId
      ? this.toMediaSummary(mediaMap.get(snapshot.coverMediaId))
      : null;
    const draftTags = snapshot
      ? (() => {
          const allTagsMap = new Map(allTags.map((t) => [t.id, t]));
          return snapshot.tagIds
            .map((id) => allTagsMap.get(id))
            .filter((t): t is Tag => Boolean(t));
        })()
      : liveTags;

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
        snapshot !== null &&
        post.draftBaseVersion !== null &&
        post.draftBaseVersion !== post.version,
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

  async getAdminById(id: string): Promise<AdminPostDetail | null> {
    const post = await this.repositories.posts.findById(id);
    if (!post || post.status === "deleted") return null;
    return this.toAdminDetail(post);
  }

  async listAdmin({
    status = "all",
    search = "",
  }: {
    status?: "all" | "published" | "draft" | "scheduled" | "archived";
    search?: string;
  } = {}): Promise<{
    posts: AdminPostSummary[];
    counts: { all: number; published: number; draft: number; scheduled: number; archived: number };
  }> {
    const now = new Date();
    const allPosts = await this.repositories.posts.listAdmin({ status: "all", now });
    const counts = { all: allPosts.length, published: 0, draft: 0, scheduled: 0, archived: 0 };
    for (const post of allPosts) {
      const eff = getEffectivePostStatus(post, now);
      if (eff === "published") counts.published++;
      else if (eff === "draft") counts.draft++;
      else if (eff === "scheduled") counts.scheduled++;
      else if (eff === "archived") counts.archived++;
    }

    const postIds = allPosts.map((p) => p.id);
    const [categories, tagsMap, commentsMap] = await Promise.all([
      this.repositories.taxonomy.listCategories(),
      this.repositories.taxonomy.getTagsForPosts(postIds),
      this.repositories.comments.countApprovedForPosts(postIds),
    ]);
    const categoriesMap = new Map(categories.map((c) => [c.id, c]));
    const terms = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);

    const summaries: AdminPostSummary[] = [];
    for (const post of allPosts) {
      const effectiveStatus = getEffectivePostStatus(post, now);
      if (status !== "all" && effectiveStatus !== status) continue;

      const snapshot = post.draftSnapshotJson;
      const displayTitle = snapshot?.title?.trim() || post.title;
      const displaySlug = snapshot?.slug?.trim() || post.slug;
      const displayCategoryId = snapshot ? snapshot.categoryId : post.categoryId;
      const category = displayCategoryId ? (categoriesMap.get(displayCategoryId) ?? null) : null;
      const postTags = tagsMap.get(post.id) ?? [];

      if (terms.length) {
        const haystack = [
          displayTitle,
          post.title,
          displaySlug,
          post.slug,
          category?.name ?? "",
          ...postTags.map((t) => t.name),
        ]
          .join(" ")
          .toLocaleLowerCase();
        if (!terms.every((term) => haystack.includes(term))) continue;
      }

      summaries.push({
        id: post.id,
        visibility: post.visibility,
        passwordProtected: Boolean(post.passwordHash),
        draftVisibility: snapshot?.visibility ?? post.visibility,
        draftPasswordProtected: Boolean(snapshot ? post.draftPasswordHash : post.passwordHash),
        hasProtectionChanges:
          !!snapshot &&
          ((snapshot.visibility ?? post.visibility) !== post.visibility ||
            post.draftPasswordHash !== post.passwordHash),
        slug: displaySlug,
        liveSlug: effectiveStatus === "published" ? post.slug : null,
        title: displayTitle,
        excerpt: snapshot?.excerpt ?? post.excerpt,
        status: post.status,
        effectiveStatus,
        hasUnpublishedChanges: post.status === "published" && snapshot !== null,
        pinned: post.pinned,
        allowComments: snapshot?.allowComments ?? post.allowComments,
        category,
        tags: postTags,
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
      });
    }

    return { posts: summaries, counts };
  }

  private async lookupIdempotentCreate(
    scopeKey: string,
    requestHash: string,
    now: Date,
    legacyPayload?: Omit<CreatePostInput, "visibility" | "accessPassword">,
  ): Promise<{
    post: AdminPostDetail;
    initialVersion: number;
    initialDraftVersion: number;
  } | null> {
    const existingKey = await this.repositories.idempotency.get(scopeKey, now);
    if (!existingKey) return null;
    const saved = existingKey.responseJson as {
      postId?: string;
      initialVersion?: number;
      initialDraftVersion?: number;
    } | null;
    const initialVersion = saved?.initialVersion ?? 1;
    const initialDraftVersion = saved?.initialDraftVersion ?? 1;
    const existingPost = saved?.postId
      ? await this.repositories.posts.findById(saved.postId)
      : undefined;
    const activeDetail =
      existingPost && existingPost.status !== "deleted"
        ? await this.toAdminDetail(existingPost)
        : null;
    if (
      existingKey.requestHash !== requestHash &&
      (!legacyPayload ||
        existingKey.requestHash !==
          createHash("sha256").update(JSON.stringify(legacyPayload)).digest("hex"))
    ) {
      throw new PostError(
        "idempotency_mismatch",
        409,
        "Request payload differs for existing idempotency key",
        activeDetail ? { post: activeDetail, initialVersion, initialDraftVersion } : undefined,
      );
    }
    if (!activeDetail) {
      throw new PostError(
        "idempotency_deleted",
        409,
        "Post created with this idempotency key was already deleted",
      );
    }
    return { post: activeDetail, initialVersion, initialDraftVersion };
  }

  async create(authorId: string, rawInput: CreatePostInput): Promise<AdminPostDetail> {
    return (await this.createWithIdempotency(authorId, rawInput)).post;
  }

  async createWithIdempotency(
    authorId: string,
    rawInput: CreatePostInput,
    idempotencyKey?: string,
  ): Promise<{
    post: AdminPostDetail;
    replayed: boolean;
    initialVersion: number;
    initialDraftVersion: number;
  }> {
    const { accessPassword, ...input } = createPostSchema.parse(rawInput);
    const trimmedKey = idempotencyKey?.trim();
    if (trimmedKey && trimmedKey.length > 128) {
      throw new PostError(
        "invalid_idempotency_key",
        400,
        "Idempotency key must be at most 128 characters",
      );
    }
    const scopeKey = trimmedKey ? `post:create:${authorId}:${trimmedKey}` : null;
    const requestHash = scopeKey ? this.access.requestHash({ ...input, accessPassword }) : null;

    if (scopeKey && requestHash) {
      // Before visibility and passwords, public creates used an unkeyed digest.
      const { visibility, ...legacyPayload } = input;
      const preExisting = await this.lookupIdempotentCreate(
        scopeKey,
        requestHash,
        new Date(),
        visibility === "public" && accessPassword === undefined ? legacyPayload : undefined,
      );
      if (preExisting) return { ...preExisting, replayed: true };
    }

    const contentJson = input.contentJson ?? EMPTY_TIPTAP_DOC;
    const title = input.title.trim() || extractLeadHeading(contentJson) || "";
    if (input.status === "published" && !title) {
      throw new PostError("title_required", 400, "Title is required to publish");
    }

    const rendered =
      input.status === "published" ? await this.renderForStorage(contentJson, title) : undefined;
    const draftStats =
      input.status === "published" ? undefined : countWords(plainText(contentJson));

    const passwordHash = await passwordChange(accessPassword);
    const now = new Date();
    const result = await this.repositories.posts.createAtomic({
      passwordHash,
      authorId,
      input,
      title,
      contentJson,
      rendered,
      draftStats,
      idempotency: scopeKey && requestHash ? { scopeKey, requestHash } : undefined,
      baseOrigin: this.baseOrigin,
      now,
    });

    if (result.kind === "idempotency_mismatch") {
      const activeDetail = result.post ? await this.toAdminDetail(result.post) : null;
      throw new PostError(
        "idempotency_mismatch",
        409,
        "Request payload differs for existing idempotency key",
        activeDetail
          ? {
              post: activeDetail,
              initialVersion: result.initialVersion,
              initialDraftVersion: result.initialDraftVersion,
            }
          : undefined,
      );
    }

    if (result.kind === "replayed") {
      return {
        post: await this.toAdminDetail(result.post),
        replayed: true,
        initialVersion: result.initialVersion,
        initialDraftVersion: result.initialDraftVersion,
      };
    }

    if (result.post.status === "published") {
      this.updateNextScheduled(result.nextScheduledAt ?? null, now.getTime());
      this.publishedStatsCache = null;
      await this.readCache.invalidate("posts", "taxonomy");
      await this.syncSearch({ postId: result.post.id });
    }

    return {
      post: await this.toAdminDetail(result.post),
      replayed: false,
      initialVersion: result.initialVersion,
      initialDraftVersion: result.initialDraftVersion,
    };
  }

  async saveDraft(id: string, rawInput: UpdatePostDraftInput): Promise<AdminPostDetail> {
    const { accessPassword, ...input } = updatePostDraftSchema.parse(rawInput);
    const post = await this.repositories.posts.saveDraftAtomic({
      passwordHash: await passwordChange(accessPassword),
      id,
      input,
      baseOrigin: this.baseOrigin,
    });
    if (post.status === "published" && input.pinned !== undefined) {
      await this.readCache.invalidate("posts");
    }
    return this.toAdminDetail(post);
  }

  async publish(id: string, rawInput: PublishPostInput = {}): Promise<AdminPostDetail> {
    const input = publishPostSchema.parse(rawInput);
    const initial = await this.repositories.posts.findById(id);
    if (!initial || initial.status === "deleted") {
      throw new PostError("not_found", 404, "Post not found");
    }

    const expectedVersion = input.expectedVersion ?? initial.version;
    const expectedDraftVersion = input.expectedDraftVersion ?? initial.draftVersion;

    if (initial.version !== expectedVersion) {
      throw new PostError("version_conflict", 409, "Post was modified concurrently", {
        currentVersion: initial.version,
        currentDraftVersion: initial.draftVersion,
      });
    }
    if (initial.draftVersion !== expectedDraftVersion) {
      throw new PostError("draft_conflict", 409, "Draft was modified concurrently", {
        currentVersion: initial.version,
        currentDraftVersion: initial.draftVersion,
      });
    }

    // Resolve the exact candidate snapshot & document BEFORE rendering so the committed payload
    // always matches what was rendered (CAS rejects any concurrent draft mutation during render).
    const snap = initial.draftSnapshotJson;
    const candidateDoc = input.contentJson ?? snap?.contentJson ?? initial.contentJson;
    const candidateTitle =
      (input.title ?? snap?.title ?? initial.title).trim() ||
      extractLeadHeading(candidateDoc) ||
      "";
    if (!candidateTitle) {
      throw new PostError("title_required", 400, "Title is required to publish");
    }
    const candidateRawSlug = input.slug?.trim() || snap?.slug?.trim() || initial.slug;
    const candidateCoverId =
      input.coverMediaId !== undefined
        ? input.coverMediaId
        : snap
          ? snap.coverMediaId
          : initial.coverMediaId;
    const candidateCategoryId =
      input.categoryId !== undefined
        ? input.categoryId
        : snap
          ? snap.categoryId
          : initial.categoryId;
    const candidateAllowComments =
      input.allowComments ?? snap?.allowComments ?? initial.allowComments;
    const candidatePinned = input.pinned ?? snap?.pinned ?? initial.pinned;
    const candidateExcerptRaw = (input.excerpt ?? snap?.excerpt ?? initial.excerpt).trim();
    const candidatePublishedAt =
      input.publishedAt !== undefined
        ? input.publishedAt
        : snap && snap.publishedAt !== undefined
          ? snap.publishedAt
          : undefined;

    const assertFutureSchedule = (nowMs: number) => {
      if (!input.requireFuture) return;
      if (candidatePublishedAt === null || candidatePublishedAt === undefined) {
        throw new PostError(
          "schedule_time_past",
          400,
          "Scheduled publish time must be in the future",
        );
      }
      const scheduledMs = Date.parse(candidatePublishedAt);
      if (!Number.isFinite(scheduledMs) || scheduledMs <= nowMs) {
        throw new PostError(
          "schedule_time_past",
          400,
          "Scheduled publish time must be in the future",
        );
      }
    };
    assertFutureSchedule(Date.now());

    // Render outside the DB write transaction so the lock stays brief.
    const rendered = await this.renderForStorage(candidateDoc, candidateTitle);
    const candidatePasswordHash = await passwordChange(input.accessPassword);
    const now = new Date();
    assertFutureSchedule(now.getTime());
    const { post, nextScheduledAt } = await this.repositories.posts.publishAtomic({
      candidateVisibility: input.visibility,
      candidatePasswordHash,
      id,
      expectedVersion,
      expectedDraftVersion,
      candidateTitle,
      candidateRawSlug,
      candidateExcerptRaw,
      candidateCoverId,
      candidateCategoryId,
      candidateAllowComments,
      candidatePinned,
      candidatePublishedAt,
      candidateDoc,
      tagIds: input.tagIds,
      tags: input.tags,
      rendered,
      baseOrigin: this.baseOrigin,
      now,
    });

    this.updateNextScheduled(nextScheduledAt, now.getTime());
    this.publishedStatsCache = null;
    await this.readCache.invalidate("posts", "taxonomy");
    await this.syncSearch({ postId: post.id });
    return this.toAdminDetail(post);
  }

  async withdraw(id: string, input: WithdrawPostInput = {}): Promise<AdminPostDetail> {
    const { post, nextScheduledAt } = await this.repositories.posts.withdrawAtomic(
      id,
      input,
      this.baseOrigin,
    );
    this.updateNextScheduled(nextScheduledAt, Date.now());
    this.publishedStatsCache = null;
    await this.readCache.invalidate("posts", "taxonomy");
    await this.syncSearch({ postId: id });
    return this.toAdminDetail(post);
  }

  async discardDraft(id: string, rawInput: DiscardDraftInput = {}): Promise<DiscardDraftResult> {
    const input = discardDraftSchema.parse(rawInput);
    const result = await this.repositories.posts.discardDraftAtomic(id, input, this.baseOrigin);
    this.updateNextScheduled(result.nextScheduledAt, Date.now());
    if (result.deleted) {
      this.publishedStatsCache = null;
      await this.readCache.invalidate("posts", "taxonomy");
      await this.syncSearch({ postId: id });
      return { deleted: true };
    }
    return { deleted: false, post: await this.toAdminDetail(result.post) };
  }

  async delete(id: string): Promise<boolean> {
    const { deleted, nextScheduledAt } = await this.repositories.posts.deleteAtomic(
      id,
      this.baseOrigin,
    );
    if (deleted) {
      this.updateNextScheduled(nextScheduledAt, Date.now());
      this.publishedStatsCache = null;
      await this.readCache.invalidate("posts", "taxonomy");
      await this.syncSearch({ postId: id });
    }
    return deleted;
  }

  async renderPreview(contentJson: TiptapDoc, title?: string) {
    return this.renderForStorage(contentJson, title ?? "");
  }
}

function buildSnippet(excerpt: string, contentText: string, terms: string[]): string {
  for (const source of [excerpt, contentText]) {
    if (!source) continue;
    const lower = source.toLocaleLowerCase();
    let best = Number.POSITIVE_INFINITY;
    for (const term of terms) {
      const idx = lower.indexOf(term);
      if (idx !== -1 && idx < best) best = idx;
    }
    if (Number.isFinite(best)) {
      const start = Math.max(0, best - 32);
      const end = Math.min(source.length, start + 140);
      const excerptSlice = graphemeSlice(source, start, end).trim();
      return `${start > 0 ? "…" : ""}${excerptSlice}${end < source.length ? "…" : ""}`;
    }
  }
  return autoExcerpt(excerpt || contentText, 140);
}
