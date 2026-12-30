import type {
  CommentStatus,
  CommentTargetDto,
  DraftSnapshot,
  EffectivePostStatus,
  PostRevisionReason,
  PostStatus,
  PostVisibility,
  SiteSettings,
  TiptapDoc,
  TocItem,
} from "../schema";
import type {
  CategorySummary,
  CategoryTreeNode,
  CategoryWithCount,
  MediaSummary,
  TagSummary,
  TagWithCount,
} from "./common";

export interface AdminMediaItem extends MediaSummary {
  sha256: string;
  sizeBytes: number;
  visibility: "public" | "private";
  createdAt: string;
}

export interface AdminPostSummary {
  visibility: PostVisibility;
  passwordProtected: boolean;
  draftVisibility: PostVisibility;
  draftPasswordProtected: boolean;
  hasProtectionChanges: boolean;
  id: string;
  slug: string;
  liveSlug: string | null;
  title: string;
  excerpt: string;
  status: PostStatus;
  effectiveStatus: EffectivePostStatus;
  hasUnpublishedChanges: boolean;
  pinned: boolean;
  allowComments: boolean;
  category: CategorySummary | null;
  tags: TagSummary[];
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
  visibility: PostVisibility;
  passwordProtected: boolean;
  draftPasswordProtected: boolean;
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  status: PostStatus;
  effectiveStatus: EffectivePostStatus;
  hasUnpublishedChanges: boolean;
  draftConflict: boolean;
  pinned: boolean;
  allowComments: boolean;
  coverMediaId: string | null;
  cover: MediaSummary | null;
  categoryId: string | null;
  category: CategorySummary | null;
  tagIds: string[];
  tags: TagSummary[];
  contentJson: TiptapDoc;
  contentHtml: string;
  toc: TocItem[];
  draftSnapshot: DraftSnapshot | null;
  draftCover: MediaSummary | null;
  draftTags: TagSummary[];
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

export interface AdminPostsListResponse {
  posts: AdminPostSummary[];
  counts: {
    all: number;
    published: number;
    draft: number;
    scheduled: number;
    archived: number;
  };
}

export type DiscardDraftResult = { deleted: true } | { deleted: false; post: AdminPostDetail };

export interface AdminPostRevisionSummary {
  id: string;
  reason: PostRevisionReason;
  label: string | null;
  title: string;
  createdAt: string;
}

export interface AdminPostRevisionDetail extends AdminPostRevisionSummary {
  excerpt: string;
  contentJson: TiptapDoc;
  coverMediaId: string | null;
  cover: MediaSummary | null;
  categoryId: string | null;
  category: CategorySummary | null;
  tagIds: string[];
  tags: TagSummary[];
}

export interface AdminPostRevisionsListResponse {
  revisions: AdminPostRevisionSummary[];
  hasMore: boolean;
}

export interface RestorePostRevisionWarnings {
  droppedCover: boolean;
  droppedCategory: boolean;
  droppedTagCount: number;
  droppedMediaCount: number;
}

export interface RestorePostRevisionResponse {
  post: AdminPostDetail;
  warnings: RestorePostRevisionWarnings;
}

export interface AdminTaxonomyResponse {
  categories: CategoryWithCount[];
  categoryTree: CategoryTreeNode[];
  tags: TagWithCount[];
}

export interface AdminCommentDTO extends CommentTargetDto {
  id: string;
  postTitle: string;
  postSlug: string;
  postStatus: string;
  rootId: string | null;
  replyToId: string | null;
  replyToAuthorName: string | null;
  isAuthor: boolean;
  authorName: string;
  authorUrl: string | null;
  emailMask: string;
  websiteMask: string;
  contentMd: string;
  contentHtml: string;
  status: "pending" | "approved" | "spam";
  createdAt: string;
}

export interface AdminCommentsListResponse {
  comments: AdminCommentDTO[];
  counts: {
    pending: number;
    approved: number;
    spam: number;
  };
}

export interface AdminModerateCommentResponse {
  id: string;
  status: CommentStatus;
}

export interface AdminCommentReplyDTO {
  id: string;
  postId: string | null;
  pageId: string | null;
  rootId: string | null;
  replyToId: string | null;
  isAuthor: boolean;
  authorName: string;
  contentMd: string;
  contentHtml: string;
  status: CommentStatus;
  createdAt: string;
}

export interface AdminReplyCommentResponse {
  reply: AdminCommentReplyDTO;
  parentApproved: boolean;
}

export interface AdminSettingsResponse {
  settings: SiteSettings;
  locked: boolean;
}

export interface AdminSessionItem {
  id: string;
  current: boolean;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface AdminSessionsResponse {
  currentSessionId: string | null;
  sessions: AdminSessionItem[];
}

export interface AdminPasskeyItem {
  id: string;
  name: string | null;
  deviceType: string;
  backedUp: boolean;
  createdAt: string | null;
}

export interface AdminSecurityOverview {
  twoFactorEnabled: boolean;
  backupCodeCount: number;
  passkeys: AdminPasskeyItem[];
}

export interface PreviewResponse {
  hasMath: boolean;
  html: string;
  toc: TocItem[];
  wordCount: number;
  readingTimeMinutes: number;
}
