import type {
  CommentTargetDto,
  PostVisibility,
  PublicMoment,
  PublicPage,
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

export interface PublicSiteStats {
  totalPosts: number;
  totalComments: number;
  latestActivityAt: string | null;
}

export interface PublicTaxonomyData {
  categories: CategoryWithCount[];
  categoryTree: CategoryTreeNode[];
  tags: TagWithCount[];
}

export interface PublicPostSummary {
  passwordProtected: boolean;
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

export interface PublicPostNeighbors {
  prev: { slug: string; title: string } | null;
  next: { slug: string; title: string } | null;
}

export interface PublicPostDetail extends PublicPostSummary {
  visibility: PostVisibility;
  contentHtml: string;
  toc: TocItem[];
  allowComments: boolean;
  authorName: string;
  neighbors: PublicPostNeighbors;
}

export interface PublicArticlePost {
  id: string;
  slug?: string;
  title: string;
  excerpt: string;
  cover: MediaSummary | null;
  category: CategorySummary | null;
  tags: TagSummary[];
  publishedAt: string | null;
  updatedAt?: string;
  readingTimeMinutes: number;
  contentHtml: string;
  toc: TocItem[];
  allowComments?: boolean;
  authorName?: string;
  viewCount?: number;
  likeCount?: number;
  commentCount?: number;
  visibility?: PostVisibility;
  passwordProtected?: boolean;
  neighbors: PublicPostNeighbors;
}

export interface PublicCommentItem extends Omit<CommentTargetDto, "targetTitle" | "targetSlug"> {
  id: string;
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

export interface PublicHomeResponse {
  front: FrontPageData;
  taxonomy: PublicTaxonomyData;
  stats: PublicSiteStats;
}

export type PublicPostResponse =
  | {
      kind: "locked";
      id: string;
      title: string;
      visibility: PostVisibility;
    }
  | {
      kind: "readable";
      restricted: boolean;
      noIndex: boolean;
      post: PublicArticlePost;
      preview: "draft" | "published" | null;
      trail: CategorySummary[];
      linkableTagIds: string[] | null;
      comments: PublicCommentItem[] | null;
      allowTurnstile: boolean;
      hasMath: boolean;
      hasMermaid: boolean;
    };

export interface PublicPageResponse {
  page: PublicPage;
  comments: PublicCommentItem[] | null;
  preview: boolean;
  noIndex: boolean;
  hasMath: boolean;
  hasMermaid: boolean;
  allowTurnstile: boolean;
}

export interface PublicArchivesResponse {
  groups: {
    month: string;
    posts: {
      slug: string;
      title: string;
      passwordProtected: boolean;
      publishedAt: string;
    }[];
  }[];
}

export interface PublicCategoriesResponse {
  taxonomy: PublicTaxonomyData;
  posts: PublicPostSummary[];
}

export interface PublicCategoryDetailResponse {
  category: CategoryWithCount;
  ancestors: CategorySummary[];
  children: CategoryWithCount[];
  posts: PublicPostSummary[];
}

export interface PublicTagDetailResponse {
  tag: TagSummary;
  posts: PublicPostSummary[];
}

export interface PublicMomentsResponse {
  items: PublicMoment[];
  hasNext: boolean;
  tags: string[];
  page: number;
  tag: string | null;
  redirectTo: string | null;
}

export interface SearchResultItem extends PublicPostSummary {
  snippet: string;
}

export interface PublicSearchResponse {
  query: string;
  results: SearchResultItem[];
}
