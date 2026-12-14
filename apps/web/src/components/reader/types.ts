export interface MediaSummary {
  id: string;
  url: string;
  originalName: string;
  mimeType: string;
  width: number | null;
  height: number | null;
}

export interface CategorySummary {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  description: string;
  sortOrder: number;
}

interface CategoryWithCount extends CategorySummary {
  directPostCount: number;
  totalPostCount: number;
  postCount: number;
  depth: number;
}

export interface CategoryTreeNode extends CategoryWithCount {
  children: CategoryTreeNode[];
}

interface TagSummary {
  id: string;
  name: string;
  slug: string;
}

export interface TagWithCount extends TagSummary {
  postCount: number;
}

export interface PublicPostSummary {
  passwordProtected?: boolean;
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  cover: MediaSummary | null;
  category: CategorySummary | null;
  tags: TagSummary[];
  pinned: boolean;
  wordCount: number;
  readingTimeMinutes: number;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  publishedAt: string | null;
  updatedAt: string;
}

export interface PublicCommentItem {
  id: string;
  postId: string | null;
  pageId?: string | null;
  rootId: string | null;
  replyToId: string | null;
  replyToAuthorName: string | null;
  isAuthor: boolean;
  authorName: string;
  authorUrl: string | null;
  avatarHash: string | null;
  contentHtml: string;
  status: "approved" | "pending";
  createdAt: string;
}

export interface CommentPolicySummary {
  moderation: "none" | "first-time" | "all";
  requireEmail: boolean;
  gravatarEnabled: boolean;
}

export interface SearchResultItem extends PublicPostSummary {
  snippet: string;
}
