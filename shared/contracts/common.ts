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

export interface CategoryWithCount extends CategorySummary {
  directPostCount: number;
  totalPostCount: number;
  postCount: number;
  depth: number;
}

export interface CategoryTreeNode extends CategoryWithCount {
  children: CategoryTreeNode[];
}

export interface TagSummary {
  id: string;
  name: string;
  slug: string;
}

export interface TagWithCount extends TagSummary {
  postCount: number;
}

export interface CommentPolicySummary {
  moderation: "none" | "first-time" | "all";
  requireEmail: boolean;
  gravatarEnabled: boolean;
}

export interface HealthResponse {
  ok?: boolean;
  db: boolean;
  migrationsReady: boolean;
  search: string;
  setupRequired: boolean;
  mode?: "setup" | "active";
}
