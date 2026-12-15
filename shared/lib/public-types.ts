import type { PublicMoment, PublicPage, TocItem } from "../schema";
import type {
  CategorySummary,
  CategoryTreeNode,
  MediaSummary,
  PublicCommentItem,
  PublicPostSummary,
  TagWithCount,
} from "./reader-types";

export interface PublicSiteStats {
  totalPosts: number;
  totalComments: number;
  latestActivityAt: string | null;
}

export interface PublicTaxonomyData {
  categories: (CategorySummary & {
    directPostCount: number;
    totalPostCount: number;
    postCount: number;
    depth: number;
  })[];
  categoryTree: CategoryTreeNode[];
  tags: TagWithCount[];
}

export interface FrontPagePayload {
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
  front: FrontPagePayload;
  taxonomy: PublicTaxonomyData;
  stats: PublicSiteStats;
}

export interface PublicArticlePost {
  id: string;
  slug?: string;
  title: string;
  excerpt: string;
  cover: MediaSummary | null;
  category: CategorySummary | null;
  tags: { id: string; name: string; slug: string }[];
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
  visibility?: "public" | "unlisted" | "private";
  passwordProtected?: boolean;
  neighbors: {
    prev: { slug: string; title: string } | null;
    next: { slug: string; title: string } | null;
  };
}

export type PublicPostResponse =
  | {
      kind: "locked";
      id: string;
      slug: string;
      title: string;
    }
  | {
      kind: "readable";
      restricted: boolean;
      noIndex: boolean;
      post: PublicArticlePost;
      preview: "draft" | "published" | null;
      trail: CategorySummary[];
      linkableTagIds: string[] | null;
      article: {
        post: PublicArticlePost;
        comments: PublicCommentItem[];
      } | null;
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
  category: CategorySummary;
  ancestors: CategorySummary[];
  children: CategorySummary[];
  posts: PublicPostSummary[];
}

export interface PublicTagDetailResponse {
  tag: { id: string; name: string; slug: string };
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
