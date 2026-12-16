import { randomBytes } from "node:crypto";
import type {
  AdminPostDetail,
  AdminPostSummary,
  AdminPostsListResponse,
  DiscardDraftResult,
  FrontPageData,
  MediaSummary,
  PublicArchivesResponse,
  PublicPostDetail,
  PublicPostSummary,
  PublicSearchResponse,
} from "../../../../shared/contracts";
import type {
  CreatePostInput,
  DiscardDraftInput,
  PublishPostInput,
  TiptapDoc,
  UpdatePostDraftInput,
  WithdrawPostInput,
} from "../../../../shared/schema";
import type {
  Category,
  CategoryWithCount,
  Post,
  Repositories,
  Tag,
} from "../../db/repositories/types";
import { PostError } from "../../errors";
import { NOOP_PUBLIC_READ_CACHE, type PublicReadCache } from "../../providers/cache/read-cache";
import type { SearchProvider } from "../../providers/search/types";
import type { StorageProvider } from "../../providers/storage/types";
import {
  EMPTY_TIPTAP_DOC,
  renderDocumentForStorage,
  rerenderOutdatedRepoDocuments,
} from "../documents";
import { PostAccessService, type PostViewer } from "../post-access";
import { getAdminById, getEffectivePostStatus, listAdminPosts } from "./admin";
import {
  createPostWithIdempotency,
  deletePost,
  discardPostDraft,
  type PostCommandDeps,
  publishPost,
  savePostDraft,
  withdrawPost,
} from "./commands";
import {
  enrichPublicSummaries,
  getFrontPage,
  getPublicArchives,
  getPublishedStats,
  groupPostsByMonth,
  listAllPublicSummaries,
  listPublicByCategorySlug,
  listPublicByTagSlug,
  type PostQueryDeps,
  resolveBySlug,
} from "./queries";
import {
  createPostScheduleState,
  type PostScheduleState,
  reconcileScheduledIfDue,
  resolvePostCacheTtlMs,
} from "./scheduling";
import { createSearchSyncQueue, type SyncSearchOptions, searchPublicPosts } from "./search";

export type {
  AdminPostDetail,
  AdminPostSummary,
  DiscardDraftResult,
  FrontPageData,
  MediaSummary,
  PublicPostDetail,
  PublicPostSummary,
};
export { EMPTY_TIPTAP_DOC, getEffectivePostStatus, groupPostsByMonth, PostError };

export class PostService {
  private readonly scheduleState: PostScheduleState;
  private readonly runSearchSync: (options?: SyncSearchOptions) => Promise<void>;
  private readonly queryDeps: PostQueryDeps;
  private readonly commandDeps: PostCommandDeps;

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
    this.scheduleState = createPostScheduleState(initialScheduledBaseline);
    this.runSearchSync = createSearchSyncQueue(repositories, search);
    const reconcile = (now?: Date) => this.reconcileScheduledIfDue(now);
    this.queryDeps = {
      repositories,
      storage,
      readCache,
      access,
      scheduleState: this.scheduleState,
      reconcileScheduledIfDue: reconcile,
    };
    this.commandDeps = {
      repositories,
      storage,
      baseOrigin,
      readCache,
      access,
      scheduleState: this.scheduleState,
      syncSearch: this.runSearchSync,
    };
  }

  getPublicCacheTtlMs(): number {
    return resolvePostCacheTtlMs(this.scheduleState);
  }

  syncSearch(options: SyncSearchOptions = {}) {
    return this.runSearchSync(options);
  }

  async rerenderOutdatedDocuments(batchSize = 25) {
    const count = await rerenderOutdatedRepoDocuments(
      [this.repositories.posts, this.repositories.pages],
      this.storage,
      batchSize,
    );
    if (count) await this.readCache.invalidate("posts");
    return count;
  }

  reconcileScheduledIfDue(now = new Date()): Promise<boolean> {
    return reconcileScheduledIfDue(
      {
        repositories: this.repositories,
        baseOrigin: this.baseOrigin,
        readCache: this.readCache,
        syncSearch: this.runSearchSync,
      },
      this.scheduleState,
      now,
    );
  }

  getPublishedStats(
    explicitNow?: Date,
  ): Promise<{ totalPosts: number; latestPublishedAt: string | null }> {
    return getPublishedStats(this.queryDeps, explicitNow);
  }

  getFrontPage(options: { page?: number; pageSize?: number } = {}): Promise<FrontPageData> {
    return getFrontPage(this.queryDeps, options);
  }

  getPublicArchives(): Promise<PublicArchivesResponse> {
    return getPublicArchives(this.queryDeps);
  }

  listPublicByCategorySlug(slug: string): Promise<{
    category: CategoryWithCount;
    ancestors: Category[];
    children: CategoryWithCount[];
    posts: PublicPostSummary[];
  } | null> {
    return listPublicByCategorySlug(this.queryDeps, slug);
  }

  listPublicByTagSlug(slug: string): Promise<{ tag: Tag; posts: PublicPostSummary[] } | null> {
    return listPublicByTagSlug(this.queryDeps, slug);
  }

  listAllPublicSummaries(): Promise<PublicPostSummary[]> {
    return listAllPublicSummaries(this.queryDeps);
  }

  async getPublicBySlug(slug: string, viewer: PostViewer = {}): Promise<PublicPostDetail | null> {
    const result = await this.resolveBySlug(slug, viewer);
    return result.kind === "readable" ? result.post : null;
  }

  resolveBySlug(
    slug: string,
    viewer: PostViewer = {},
  ): Promise<
    | { kind: "missing" }
    | { kind: "locked"; id: string; title: string; visibility: Post["visibility"] }
    | { kind: "readable"; post: PublicPostDetail }
  > {
    return resolveBySlug(this.queryDeps, slug, viewer);
  }

  searchPublic(query: string, limit = 20): Promise<PublicSearchResponse> {
    return searchPublicPosts(
      {
        repositories: this.repositories,
        search: this.search,
        reconcileScheduledIfDue: (now) => this.reconcileScheduledIfDue(now),
        enrichPublicSummaries: (rows) => enrichPublicSummaries(this.queryDeps, rows),
      },
      query,
      limit,
    );
  }

  getAdminById(id: string): Promise<AdminPostDetail | null> {
    return getAdminById(this.queryDeps, id);
  }

  listAdmin(
    options: {
      status?: "all" | "published" | "draft" | "scheduled" | "archived";
      search?: string;
    } = {},
  ): Promise<AdminPostsListResponse> {
    return listAdminPosts(this.queryDeps, options);
  }

  async create(authorId: string, rawInput: CreatePostInput): Promise<AdminPostDetail> {
    return (await this.createWithIdempotency(authorId, rawInput)).post;
  }

  createWithIdempotency(
    authorId: string,
    rawInput: CreatePostInput,
    idempotencyKey?: string,
  ): Promise<{
    post: AdminPostDetail;
    replayed: boolean;
    initialVersion: number;
    initialDraftVersion: number;
  }> {
    return createPostWithIdempotency(this.commandDeps, authorId, rawInput, idempotencyKey);
  }

  saveDraft(id: string, rawInput: UpdatePostDraftInput): Promise<AdminPostDetail> {
    return savePostDraft(this.commandDeps, id, rawInput);
  }

  publish(id: string, rawInput: PublishPostInput = {}): Promise<AdminPostDetail> {
    return publishPost(this.commandDeps, id, rawInput);
  }

  withdraw(id: string, input: WithdrawPostInput = {}): Promise<AdminPostDetail> {
    return withdrawPost(this.commandDeps, id, input);
  }

  discardDraft(id: string, rawInput: DiscardDraftInput = {}): Promise<DiscardDraftResult> {
    return discardPostDraft(this.commandDeps, id, rawInput);
  }

  delete(id: string): Promise<boolean> {
    return deletePost(this.commandDeps, id);
  }

  renderPreview(contentJson: TiptapDoc, title?: string) {
    return renderDocumentForStorage(contentJson, title ?? "", this.storage);
  }
}
