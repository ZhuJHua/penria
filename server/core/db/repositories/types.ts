import type { RestorePostRevisionWarnings } from "../../../../shared/contracts";
import type {
  CommentStatus,
  CommentTarget,
  CommentTargetDto,
  CreateCommentInput,
  CreatePostInput,
  DiscardDraftInput,
  DraftSnapshot,
  Moment,
  MomentQuery,
  PageDto,
  PostRevisionReason,
  PostStatus,
  PostVisibility,
  SiteSettings,
  TiptapDoc,
  TocItem,
  UpdatePostDraftInput,
  WithdrawPostInput,
} from "../../../../shared/schema";
import type { SearchDocument } from "../../providers/search/types";

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface User {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  role: string;
  twoFactorEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface Post {
  visibility: PostVisibility;
  passwordHash: string | null;
  draftPasswordHash: string | null;
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  coverMediaId: string | null;
  rendererVersion: string;
  contentJson: TiptapDoc;
  contentHtml: string;
  contentText: string;
  tocJson: TocItem[];
  draftSnapshotJson: DraftSnapshot | null;
  draftVersion: number;
  draftBaseVersion: number | null;
  draftUpdatedAt: Date | null;
  wordCount: number;
  readingTimeMinutes: number;
  status: PostStatus;
  pinned: boolean;
  allowComments: boolean;
  categoryId: string | null;
  authorId: string;
  version: number;
  viewCount: number;
  likeCount: number;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type FeedPost = Pick<
  Post,
  | "id"
  | "slug"
  | "title"
  | "excerpt"
  | "contentHtml"
  | "categoryId"
  | "publishedAt"
  | "createdAt"
  | "updatedAt"
>;

export type PostSummary = Omit<
  Post,
  | "passwordHash"
  | "draftPasswordHash"
  | "contentJson"
  | "contentHtml"
  | "contentText"
  | "tocJson"
  | "draftSnapshotJson"
> & { passwordProtected: boolean };

export type PostSearchSummary = PostSummary & { contentText: string };
export type AdminPostSummaryRow = Omit<
  Post,
  "contentJson" | "contentHtml" | "contentText" | "tocJson" | "draftSnapshotJson"
> & {
  hasDraft: boolean;
  draftTitle: string | null;
  draftSlug: string | null;
  draftExcerpt: string | null;
  draftCategoryId: string | null;
  draftVisibility: PostVisibility | null;
  draftAllowComments: boolean | null;
};
export interface AdminPostStatusCounts {
  all: number;
  published: number;
  draft: number;
  scheduled: number;
  archived: number;
}
export type PostNeighbor = Pick<Post, "id" | "slug" | "title">;

export interface NewPost {
  visibility?: PostVisibility;
  passwordHash?: string | null;
  draftPasswordHash?: string | null;
  id?: string;
  slug: string;
  title: string;
  excerpt?: string;
  coverMediaId?: string | null;
  rendererVersion?: string;
  contentJson: TiptapDoc;
  contentHtml?: string;
  contentText?: string;
  tocJson?: TocItem[];
  draftSnapshotJson?: DraftSnapshot | null;
  draftVersion?: number;
  draftBaseVersion?: number | null;
  draftUpdatedAt?: Date | null;
  wordCount?: number;
  readingTimeMinutes?: number;
  status?: PostStatus;
  pinned?: boolean;
  allowComments?: boolean;
  categoryId?: string | null;
  authorId: string;
  version?: number;
  viewCount?: number;
  likeCount?: number;
  publishedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export type PublishedPatch = Partial<
  Omit<
    NewPost,
    | "id"
    | "version"
    | "createdAt"
    | "draftSnapshotJson"
    | "draftPasswordHash"
    | "draftVersion"
    | "draftBaseVersion"
    | "draftUpdatedAt"
  >
>;

export interface Media {
  id: string;
  sha256: string;
  status: "pending" | "ready" | "deleting";
  visibility: "private" | "public";
  storageDriver: "local";
  storageKey: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  uploadedBy: string | null;
  createdAt: Date;
}

export interface NewMedia {
  id?: string;
  sha256: string;
  storageDriver: "local";
  storageKey: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  uploadedBy?: string | null;
  createdAt?: Date;
}

export type Settings = Record<string, JsonValue>;

export interface Tag {
  id: string;
  slug: string;
  name: string;
  createdAt: Date;
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  parentId: string | null;
  description: string;
  sortOrder: number;
  createdAt: Date;
}

export type CategoryWithCount = Category & {
  postCount: number;
  directPostCount: number;
  totalPostCount: number;
  depth: number;
};

export interface CategoryTreeNode extends CategoryWithCount {
  children: CategoryTreeNode[];
}

export type TagWithCount = Tag & { postCount: number };

export interface Comment {
  id: string;
  postId: string | null;
  pageId: string | null;
  rootId: string | null;
  replyToId: string | null;
  userId: string | null;
  isAuthor: boolean;
  authorName: string;
  authorEmail: string | null;
  authorEmailHash: string | null;
  authorUrl: string | null;
  visitorTokenHash: string | null;
  ipHash: string | null;
  contentMd: string;
  contentHtml: string;
  status: CommentStatus;
  createdAt: Date;
  updatedAt: Date;
}

export type NewComment = ({ postId: string; pageId?: null } | { postId?: null; pageId: string }) & {
  id?: string;
  rootId?: string | null;
  replyToId?: string | null;
  userId?: string | null;
  isAuthor?: boolean;
  authorName: string;
  authorEmail?: string | null;
  authorEmailHash?: string | null;
  authorUrl?: string | null;
  visitorTokenHash?: string | null;
  ipHash?: string | null;
  contentMd: string;
  contentHtml: string;
  status?: CommentStatus;
  createdAt?: Date;
  updatedAt?: Date;
};

export type AdminPostFilterStatus = "all" | "published" | "draft" | "scheduled" | "archived";

export interface AdminPostListFilter {
  status?: AdminPostFilterStatus;
  categoryIds?: readonly string[];
  tagId?: string;
  visibility?: PostVisibility;
  search?: string;
  limit?: number;
  offset?: number;
  now?: Date;
}

export interface IdempotencyRecord {
  scopeKey: string;
  requestHash: string;
  statusCode: number;
  responseJson: unknown;
  expiresAt: Date;
}

export interface RenderedPostPayload {
  html: string;
  text: string;
  toc: TocItem[];
  rendererVersion: string;
  wordCount: number;
  readingTimeMinutes: number;
}

export interface CreatePostAtomicInput {
  passwordHash?: string | null;
  authorId: string;
  input: Omit<CreatePostInput, "accessPassword">;
  title: string;
  contentJson: TiptapDoc;
  rendered?: RenderedPostPayload;
  idempotency?: { scopeKey: string; requestHash: string };
  baseOrigin?: string;
  now?: Date;
}

export type CreatePostAtomicResult =
  | {
      kind: "replayed";
      post: Post;
      initialVersion: number;
      initialDraftVersion: number;
    }
  | {
      kind: "idempotency_mismatch";
      post: Post | null;
      initialVersion: number;
      initialDraftVersion: number;
    }
  | {
      kind: "created";
      post: Post;
      initialVersion: number;
      initialDraftVersion: number;
      nextScheduledAt?: Date | null;
    };

export interface SaveDraftAtomicInput {
  passwordHash?: string | null;
  id: string;
  input: Omit<UpdatePostDraftInput, "accessPassword">;
  baseOrigin?: string;
  now?: Date;
  autoRevisionIntervalMs?: number;
}

export interface PostRevisionSummary {
  id: string;
  postId: string;
  reason: PostRevisionReason;
  label: string | null;
  title: string;
  createdAt: Date;
}

export interface PostRevision extends PostRevisionSummary {
  excerpt: string;
  contentJson: TiptapDoc;
  coverMediaId: string | null;
  categoryId: string | null;
  tagIds: string[];
}

export interface CreatePostRevisionAtomicInput {
  postId: string;
  label?: string;
  now?: Date;
}

export interface RestorePostRevisionAtomicInput {
  postId: string;
  revisionId: string;
  expectedVersion: number;
  expectedDraftVersion: number;
  baseOrigin?: string;
  now?: Date;
}

export interface RestorePostRevisionAtomicResult {
  post: Post;
  warnings: RestorePostRevisionWarnings;
}

export interface PublishPostAtomicInput {
  candidateVisibility?: PostVisibility;
  candidatePasswordHash?: string | null;
  id: string;
  expectedVersion: number;
  expectedDraftVersion: number;
  candidateTitle: string;
  candidateRawSlug: string;
  candidateExcerptRaw: string;
  candidateCoverId: string | null;
  candidateCategoryId: string | null;
  candidateAllowComments: boolean;
  candidatePinned: boolean;
  candidatePublishedAt: string | null | undefined;
  candidateDoc: TiptapDoc;
  tagIds?: string[];
  tags?: string[];
  rendered: RenderedPostPayload;
  baseOrigin?: string;
  now?: Date;
}

export interface PublishPostAtomicResult {
  post: Post;

  nextScheduledAt: Date | null;
}

export interface WithdrawPostAtomicResult {
  post: Post;
  nextScheduledAt: Date | null;
}

export type DiscardDraftAtomicResult =
  | { deleted: true; nextScheduledAt: Date | null }
  | { deleted: false; post: Post; nextScheduledAt: Date | null };

export interface DeletePostAtomicResult {
  deleted: boolean;
  nextScheduledAt: Date | null;
}

export interface ReconcileScheduledResult {
  newlyLive: SearchDocument[];
  nextScheduledAt: Date | null;
}

export interface CreateCommentAtomicInput {
  target: CommentTarget;
  canReadPost?: (post: Post) => boolean;
  data: CreateCommentInput;
  adminUser?: { id: string; name: string; email: string } | null;
  visitorTokenHash: string;
  ipHash: string | null;
  authorEmail: string | null;
  authorEmailHash: string | null;
  renderedHtml: string;
  linkCount: number;
  idempotency?: { scopeKey: string; requestHash: string };
  resolveSettings: (stored: Settings) => SiteSettings;
  now: Date;
}

export interface CreateCommentAtomicResult {
  comment: Comment;
  replyToAuthorName: string | null;
  gravatarEnabled: boolean;
  replayed: boolean;
}

export type { CommentTarget };
export type MomentRow = Omit<Moment, "createdAt" | "updatedAt"> & {
  createdAt: Date;
  updatedAt: Date;
};
export type PageRow = Omit<PageDto, "createdAt" | "updatedAt" | "publishedAt"> & {
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
};
export type NewMoment = Omit<MomentRow, "id" | "createdAt" | "updatedAt">;
export type NewPage = Omit<PageRow, "id" | "version" | "createdAt" | "updatedAt">;
export interface MomentRepository {
  list(
    options?: Partial<MomentQuery> & { includePrivate?: boolean; lookahead?: boolean },
  ): Promise<MomentRow[]>;
  getById(id: string): Promise<MomentRow | undefined>;
  create(input: NewMoment, baseOrigin?: string): Promise<MomentRow>;
  update(
    id: string,
    patch: Partial<Omit<NewMoment, "authorId">> & { expectedUpdatedAt?: Date },
    baseOrigin?: string,
  ): Promise<MomentRow | undefined>;
  delete(id: string, baseOrigin?: string): Promise<boolean>;
  hasPublicMoments(): Promise<boolean>;
  getLatestPublicAt(): Promise<Date | null>;
  listDistinctPublicTags(): Promise<string[]>;
}
export interface PageRepository {
  list(options?: { publishedOnly?: boolean }): Promise<PageRow[]>;
  getById(id: string): Promise<PageRow | undefined>;
  getBySlug(slug: string): Promise<PageRow | undefined>;
  create(input: NewPage, baseOrigin?: string): Promise<PageRow>;
  update(
    id: string,
    patch: Partial<Omit<NewPage, "authorId">>,
    expectedVersion: number,
    baseOrigin?: string,
  ): Promise<PageRow | undefined>;
  delete(id: string, baseOrigin?: string): Promise<boolean>;
  listNavPages(): Promise<Pick<PageRow, "id" | "title" | "slug" | "navOrder">[]>;
  listOutdated(rendererVersion: string, limit: number, after?: string): Promise<PageRow[]>;
  storeRender(id: string, version: number, rendered: RenderedPostPayload): Promise<boolean>;
}
export interface PostRepository {
  listOutdated(rendererVersion: string, limit: number, after?: string): Promise<Post[]>;
  storeRender(id: string, version: number, rendered: RenderedPostPayload): Promise<boolean>;
  pendingSearch(limit: number, postId?: string): Promise<{ id: string; postId: string }[]>;
  finishSearch(ids: string[]): Promise<void>;
  findReferencingMedia(
    id: string,
    baseOrigin?: string,
  ): Promise<Pick<Post, "id" | "status" | "visibility" | "passwordHash" | "publishedAt">[]>;
  findById(id: string): Promise<Post | undefined>;
  findBySlug(slug: string): Promise<Post | undefined>;
  findPublishedBySlug(slug: string, now?: Date): Promise<Post | undefined>;
  getPublishedStats(now?: Date): Promise<{ totalPosts: number; latestPublishedAt: Date | null }>;
  listFeedPosts(limit: number, now?: Date): Promise<FeedPost[]>;
  listPublishedSummaries(options?: {
    now?: Date;
    limit?: number;
    offset?: number;
    includeLocked?: boolean;
    orderBy?: "editorial" | "chronological";
  }): Promise<PostSummary[]>;
  findPublishedSummariesByIds(ids: readonly string[], now?: Date): Promise<PostSearchSummary[]>;
  listPublishedSummariesByCategoryIds(
    categoryIds: readonly string[],
    now?: Date,
  ): Promise<PostSummary[]>;
  listPublishedSummariesByTag(tagId: string, now?: Date): Promise<PostSummary[]>;
  listAdminSummaries(
    filter?: AdminPostListFilter,
  ): Promise<{ rows: AdminPostSummaryRow[]; total: number }>;
  countAdminByStatus(now?: Date): Promise<AdminPostStatusCounts>;
  findNeighbors(
    postId: string,
    now?: Date,
  ): Promise<{ prev: PostNeighbor | null; next: PostNeighbor | null }>;
  listSearchDocuments(now?: Date): Promise<SearchDocument[]>;
  create(post: NewPost): Promise<Post>;
  updateWithVersion(id: string, expectedVersion: number, patch: PublishedPatch): Promise<boolean>;
  saveDraft(
    id: string,
    snapshot: DraftSnapshot,
    baseVersion: number,
    expectedDraftVersion?: number,
    expectedVersion?: number,
  ): Promise<boolean>;
  incrementViewsBatch(deltas: ReadonlyMap<string, number>): Promise<void>;
  setLike(
    postId: string,
    visitorHash: string,
    liked: boolean,
    canRead?: (post: Post) => boolean,
  ): Promise<{ liked: boolean; likeCount: number } | null>;
  hasLiked(postId: string, visitorHash: string): Promise<boolean>;
  // Coarse-grained atomic multi-step operations (100% sync tx on SQLite; async tx on Postgres)
  createAtomic(params: CreatePostAtomicInput): Promise<CreatePostAtomicResult>;
  saveDraftAtomic(params: SaveDraftAtomicInput): Promise<Post>;
  publishAtomic(params: PublishPostAtomicInput): Promise<PublishPostAtomicResult>;
  withdrawAtomic(
    id: string,
    input?: WithdrawPostInput,
    baseOrigin?: string,
  ): Promise<WithdrawPostAtomicResult>;
  discardDraftAtomic(
    id: string,
    input: DiscardDraftInput,
    baseOrigin?: string,
  ): Promise<DiscardDraftAtomicResult>;
  deleteAtomic(id: string, baseOrigin?: string): Promise<DeletePostAtomicResult>;
  reconcileScheduledAtomic(options: {
    now: Date;
    dueSince?: Date;
    baseOrigin?: string;
  }): Promise<ReconcileScheduledResult>;
  listRevisions(
    postId: string,
    options?: { limit?: number },
  ): Promise<{ revisions: PostRevisionSummary[]; hasMore: boolean }>;
  findRevisionById(postId: string, revisionId: string): Promise<PostRevision | undefined>;
  createRevisionAtomic(params: CreatePostRevisionAtomicInput): Promise<PostRevision>;
  restoreRevisionAtomic(
    params: RestorePostRevisionAtomicInput,
  ): Promise<RestorePostRevisionAtomicResult>;
  deleteRevision(postId: string, revisionId: string): Promise<boolean>;
}

export interface MediaRepository {
  findById(id: string): Promise<Media | undefined>;
  findByIds(ids: readonly string[]): Promise<Map<string, Media>>;
  findBySha256(hash: string): Promise<Media | undefined>;
  listReady(): Promise<Media[]>;
  claimPending(row: NewMedia): Promise<Media>;
  markReady(id: string): Promise<Media | undefined>;
  markDeletingIfUnusedAtomic(id: string, baseOrigin?: string): Promise<Media | null>;
  deleteById(id: string): Promise<boolean>;
}

export interface SettingsRepository {
  getAll(): Promise<Settings>;
  get(key: string): Promise<Settings[string] | undefined>;
  setMany(values: Settings): Promise<void>;
  update(compute: (current: Settings) => Settings): Promise<Settings>;
  seedIfEmpty(values: Settings): Promise<void>;
}

export interface TaxonomyRepository {
  listCategories(): Promise<Category[]>;
  listTags(): Promise<Tag[]>;
  findCategoryById(id: string): Promise<Category | undefined>;
  findTagBySlug(slug: string): Promise<Tag | undefined>;
  listCategoriesWithCounts(options?: {
    publishedOnly?: boolean;
    now?: Date;
  }): Promise<CategoryWithCount[]>;
  listTagsWithCounts(options?: { publishedOnly?: boolean; now?: Date }): Promise<TagWithCount[]>;
  createCategory(input: {
    name: string;
    slug?: string;
    parentId?: string | null;
    description?: string;
    sortOrder?: number;
  }): Promise<Category>;
  updateCategory(
    id: string,
    input: {
      name?: string;
      slug?: string;
      parentId?: string | null;
      description?: string;
      sortOrder?: number;
    },
  ): Promise<Category | undefined>;
  deleteCategory(id: string): Promise<boolean>;
  createTag(input: { name: string; slug?: string }): Promise<Tag>;
  updateTag(id: string, input: { name?: string; slug?: string }): Promise<Tag | undefined>;
  deleteTag(id: string): Promise<boolean>;
  ensureTags(names: string[]): Promise<Tag[]>;
  getPostTags(postId: string): Promise<Tag[]>;
  getTagsForPosts(postIds: readonly string[]): Promise<Map<string, Tag[]>>;
}

export interface CommentRepository {
  findById(id: string): Promise<Comment | undefined>;
  create(row: NewComment): Promise<Comment>;
  createAtomic(params: CreateCommentAtomicInput): Promise<CreateCommentAtomicResult>;
  listApproved(target: CommentTarget): Promise<Comment[]>;
  listPendingByVisitor(target: CommentTarget, visitorTokenHash: string): Promise<Comment[]>;
  listAdmin(filter?: {
    status?: "pending" | "approved" | "spam";
    postId?: string;
    pageId?: string;
  }): Promise<(Comment & CommentTargetDto & { targetStatus: string })[]>;
  listAllActive(): Promise<Comment[]>;
  countByStatus(): Promise<{ pending: number; approved: number; spam: number }>;
  getPublicApprovedStats(
    now?: Date,
  ): Promise<{ totalComments: number; latestCommentAt: Date | null }>;
  countApprovedForPosts(postIds: readonly string[]): Promise<Map<string, number>>;
  updateStatus(id: string, status: Comment["status"]): Promise<Comment | undefined>;
  replyAsAuthor(
    parentId: string,
    reply: Omit<NewComment, "postId" | "pageId" | "rootId" | "replyToId">,
  ): Promise<{ reply: Comment; parentApproved: boolean } | undefined>;
}

export interface IdempotencyRepository {
  get(scopeKey: string, now?: Date): Promise<IdempotencyRecord | undefined>;
}

export interface AdminRepository {
  setupRequired(): Promise<boolean>;
  findById(id: string): Promise<User | undefined>;
  findPrimaryAdmin(): Promise<User | undefined>;
  claim(
    user: { name: string; email: string },
    passwordHash: string,
    initialSettings?: Settings,
  ): Promise<string>;
  resetAllTwoFactor(): Promise<number>;
}

export interface Repositories {
  moments: MomentRepository;
  pages: PageRepository;
  posts: PostRepository;
  media: MediaRepository;
  settings: SettingsRepository;
  taxonomy: TaxonomyRepository;
  comments: CommentRepository;
  idempotency: IdempotencyRepository;
  admins: AdminRepository;
}
