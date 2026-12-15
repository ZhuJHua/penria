import { isSafeAdminRedirect } from "#shared/lib/site";
import type {
  ApiKeyScope,
  CreateCategoryInput,
  CreateMomentInput,
  CreatePageInput,
  CreatePostInput,
  CreateTagInput,
  CustomFontSlotConfig,
  CustomFontsSettings,
  DraftSnapshot,
  EffectivePostStatus,
  FontSlot,
  Moment,
  PageDto,
  PostVisibility,
  PublishPostInput,
  SetupCompleteInput,
  SetupCompleteResponse,
  SetupStateResponse,
  SetupTestConnectionInput,
  SetupTestConnectionResponse,
  SiteSettings,
  TiptapDoc,
  TocItem,
  UpdateCategoryInput,
  UpdateFontWeightsInput,
  UpdateMomentInput,
  UpdatePageInput,
  UpdatePostDraftInput,
  UpdateSiteSettingsInput,
  UpdateTagInput,
  WithdrawPostInput,
} from "#shared/schema";

export { isSafeAdminRedirect };

interface HealthResponse {
  ok?: boolean;
  db: boolean;
  migrationsReady: boolean;
  search: string;
  setupRequired: boolean;
  mode?: "setup" | "active";
}

export interface CategoryRecord {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  description: string;
  sortOrder: number;
  createdAt?: string;
  postCount?: number;
  directPostCount?: number;
  totalPostCount?: number;
  depth?: number;
}

export interface CategoryTreeNode extends CategoryRecord {
  postCount: number;
  directPostCount: number;
  totalPostCount: number;
  depth: number;
  children: CategoryTreeNode[];
}

export interface TagRecord {
  id: string;
  name: string;
  slug: string;
  postCount?: number;
}

export interface MediaSummary {
  id: string;
  url: string;
  originalName: string;
  mimeType: string;
  width: number | null;
  height: number | null;
}

export interface AdminMediaItem extends MediaSummary {
  sha256: string;
  sizeBytes: number;
  visibility: "public" | "private";
  createdAt: string;
}

export interface AdminPostSummary {
  draftVisibility: PostVisibility;
  draftPasswordProtected: boolean;
  hasProtectionChanges: boolean;
  visibility: PostVisibility;
  passwordProtected: boolean;
  id: string;
  slug: string;
  liveSlug: string | null;
  title: string;
  excerpt: string;
  status: "draft" | "published" | "archived" | "deleted";
  effectiveStatus: EffectivePostStatus;
  hasUnpublishedChanges: boolean;
  pinned: boolean;
  allowComments: boolean;
  category: CategoryRecord | null;
  tags: TagRecord[];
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
  status: "draft" | "published" | "archived" | "deleted";
  effectiveStatus: EffectivePostStatus;
  hasUnpublishedChanges: boolean;
  draftConflict: boolean;
  pinned: boolean;
  allowComments: boolean;
  coverMediaId: string | null;
  cover: MediaSummary | null;
  categoryId: string | null;
  category: CategoryRecord | null;
  tagIds: string[];
  tags: TagRecord[];
  contentJson: TiptapDoc;
  contentHtml: string;
  toc: TocItem[];
  draftSnapshot: DraftSnapshot | null;
  draftCover: MediaSummary | null;
  draftTags: TagRecord[];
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

export interface AdminCommentItem {
  id: string;
  postId: string | null;
  pageId: string | null;
  targetId: string;
  targetKind: "post" | "page";
  targetTitle: string;
  targetSlug: string;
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
  comments: AdminCommentItem[];
  counts: {
    pending: number;
    approved: number;
    spam: number;
  };
}

interface AdminSettingsResponse {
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

export interface AdminApiKeyItem {
  id: string;
  name: string;
  prefix: string;
  start: string;
  enabled: boolean;
  permissions: Record<string, string[]> | null;
  expiresAt: string | null;
  lastRequest: string | null;
  createdAt: string;
}

export interface CreatedApiKeyItem {
  id: string;
  name: string;
  key: string;
  prefix: string;
  start: string;
  permissions: Record<string, string[]> | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface PreviewResponse {
  hasMath: boolean;
  html: string;
  toc: TocItem[];
  wordCount: number;
  readingTimeMinutes: number;
}

interface DiscardDraftRequest {
  expectedStatus?: "draft" | "published";
  expectedVersion?: number;
  expectedDraftVersion?: number;
}

type DiscardDraftResponse = { deleted: true } | { deleted: false; post: AdminPostDetail };

interface IdempotencyMismatchResult {
  post: AdminPostDetail;
  initialVersion: number;
  initialDraftVersion: number;
}

export class AdminApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "AdminApiError";
  }
}

export function buildLoginRedirectHref(target?: string): string {
  const candidate =
    target ??
    (typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.search}${window.location.hash}`
      : "");
  const safe = isSafeAdminRedirect(candidate);
  return safe ? `/admin/login?redirect=${encodeURIComponent(safe)}` : "/admin/login";
}

export function extractIdempotencyConflict(error: unknown): IdempotencyMismatchResult | null {
  if (!(error instanceof AdminApiError) || error.code !== "idempotency_mismatch") return null;
  const details = error.details;
  const post = details?.post;
  if (!post || typeof post !== "object" || typeof (post as { id?: unknown }).id !== "string") {
    return null;
  }
  return {
    post: post as AdminPostDetail,
    initialVersion: typeof details?.initialVersion === "number" ? details.initialVersion : 1,
    initialDraftVersion:
      typeof details?.initialDraftVersion === "number" ? details.initialDraftVersion : 1,
  };
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(url, {
    credentials: "same-origin",
    cache: "no-store",
    ...init,
    headers,
  });
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const obj = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    const code = typeof obj.error === "string" ? obj.error : `http_${response.status}`;
    const message = typeof obj.message === "string" ? obj.message : response.statusText || code;
    const headerRetry = response.headers.get("retry-after");
    const headerSeconds = headerRetry ? Number.parseInt(headerRetry, 10) : Number.NaN;
    const bodySeconds =
      typeof obj.retryAfterSeconds === "number"
        ? obj.retryAfterSeconds
        : typeof obj.retryAfter === "number"
          ? obj.retryAfter
          : Number.NaN;
    const retryAfterSeconds =
      Number.isFinite(bodySeconds) && bodySeconds > 0
        ? Math.ceil(bodySeconds)
        : Number.isFinite(headerSeconds) && headerSeconds > 0
          ? headerSeconds
          : undefined;
    throw new AdminApiError(response.status, code, message, obj, retryAfterSeconds);
  }
  return data as T;
}

export const adminApi = {
  listMoments: (page: number) =>
    requestJson<{ moments: Moment[] }>(`/api/admin/moments?page=${page}`),
  createMoment: (input: CreateMomentInput) =>
    requestJson<{ moment: Moment }>("/api/admin/moments", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateMoment: (id: string, input: UpdateMomentInput) =>
    requestJson<{ moment: Moment }>(`/api/admin/moments/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deleteMoment: (id: string) =>
    requestJson<{ deleted: true }>(`/api/admin/moments/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  listPages: () => requestJson<{ pages: PageDto[] }>("/api/admin/pages"),
  getPage: (id: string) =>
    requestJson<{ page: PageDto }>(`/api/admin/pages/${encodeURIComponent(id)}`),
  createPage: (input: CreatePageInput) =>
    requestJson<{ page: PageDto }>("/api/admin/pages", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updatePage: (id: string, input: UpdatePageInput) =>
    requestJson<{ page: PageDto }>(`/api/admin/pages/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deletePage: (id: string) =>
    requestJson<{ deleted: true }>(`/api/admin/pages/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  getHealth: () => requestJson<HealthResponse>("/api/health"),

  getSetupState: () => requestJson<SetupStateResponse>("/api/setup/state"),

  verifySetupToken: (token: string) =>
    requestJson<{ ok: true }>("/api/setup/verify-token", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),

  testSetupConnection: (payload: SetupTestConnectionInput) =>
    requestJson<SetupTestConnectionResponse>("/api/setup/test-connection", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  completeSetup: (payload: SetupCompleteInput) =>
    requestJson<SetupCompleteResponse>("/api/setup/complete", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listPosts: (params: { status?: string; q?: string } = {}) => {
    const search = new URLSearchParams();
    if (params.status && params.status !== "all") search.set("status", params.status);
    if (params.q?.trim()) search.set("q", params.q.trim());
    const qs = search.toString();
    return requestJson<AdminPostsListResponse>(`/api/admin/posts${qs ? `?${qs}` : ""}`);
  },

  getPost: (id: string) =>
    requestJson<{ post: AdminPostDetail }>(`/api/admin/posts/${encodeURIComponent(id)}`),

  createPost: (body: Partial<CreatePostInput>, idempotencyKey?: string) =>
    requestJson<{
      post: AdminPostDetail;
      initialVersion?: number;
      initialDraftVersion?: number;
    }>("/api/admin/posts", {
      method: "POST",
      headers: idempotencyKey ? { "X-Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(body),
    }),

  savePostDraft: (id: string, body: UpdatePostDraftInput) =>
    requestJson<{ post: AdminPostDetail }>(`/api/admin/posts/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  publishPost: (id: string, body: PublishPostInput = {}) =>
    requestJson<{ post: AdminPostDetail }>(`/api/admin/posts/${encodeURIComponent(id)}/publish`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  withdrawPost: (id: string, body: WithdrawPostInput = {}) =>
    requestJson<{ post: AdminPostDetail }>(`/api/admin/posts/${encodeURIComponent(id)}/withdraw`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  discardPostDraft: (id: string, body: DiscardDraftRequest = {}) =>
    requestJson<DiscardDraftResponse>(`/api/admin/posts/${encodeURIComponent(id)}/discard-draft`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  deletePost: (id: string) =>
    requestJson<{ deleted: true }>(`/api/admin/posts/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  previewPost: (body: { title?: string; contentJson: TiptapDoc }) =>
    requestJson<PreviewResponse>("/api/admin/posts/preview", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getTaxonomy: () =>
    requestJson<{
      categories: CategoryRecord[];
      categoryTree: CategoryTreeNode[];
      tags: TagRecord[];
    }>("/api/admin/taxonomy"),

  createCategory: (body: Partial<CreateCategoryInput> & { name: string }) =>
    requestJson<{ category: CategoryRecord }>("/api/admin/categories", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateCategory: (id: string, body: UpdateCategoryInput) =>
    requestJson<{ category: CategoryRecord }>(`/api/admin/categories/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  deleteCategory: (id: string) =>
    requestJson<{ deleted: true }>(`/api/admin/categories/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  createTag: (body: CreateTagInput) =>
    requestJson<{ tag: TagRecord }>("/api/admin/tags", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateTag: (id: string, body: UpdateTagInput) =>
    requestJson<{ tag: TagRecord }>(`/api/admin/tags/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  deleteTag: (id: string) =>
    requestJson<{ deleted: true }>(`/api/admin/tags/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  listMedia: () => requestJson<{ media: AdminMediaItem[] }>("/api/admin/media"),

  uploadMedia: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return requestJson<AdminMediaItem>("/api/admin/media", {
      method: "POST",
      body: form,
    });
  },

  deleteMedia: (id: string) =>
    requestJson<{ deleted: true }>(`/api/admin/media/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  listComments: (params: { status?: "pending" | "approved" | "spam"; postId?: string } = {}) => {
    const search = new URLSearchParams();
    if (params.status) search.set("status", params.status);
    if (params.postId) search.set("postId", params.postId);
    const qs = search.toString();
    return requestJson<AdminCommentsListResponse>(`/api/admin/comments${qs ? `?${qs}` : ""}`);
  },

  moderateComment: (id: string, action: "approve" | "spam" | "restore" | "delete") =>
    requestJson<{ ok?: true; deleted?: true; comment?: AdminCommentItem }>(
      `/api/admin/comments/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ action }),
      },
    ),

  replyComment: (id: string, contentMd: string) =>
    requestJson<{ comment: AdminCommentItem }>(
      `/api/admin/comments/${encodeURIComponent(id)}/reply`,
      {
        method: "POST",
        body: JSON.stringify({ contentMd }),
      },
    ),

  getSettings: () => requestJson<AdminSettingsResponse>("/api/admin/settings"),

  updateSettings: (patch: UpdateSiteSettingsInput) =>
    requestJson<AdminSettingsResponse>("/api/admin/settings", {
      method: "PUT",
      body: JSON.stringify(patch),
    }),

  uploadFont: (slot: FontSlot, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return requestJson<{
      slot: FontSlot;
      font: CustomFontSlotConfig;
      fonts: CustomFontsSettings;
    }>(`/api/admin/fonts/${slot}`, {
      method: "POST",
      body: form,
    });
  },

  updateFontWeights: (slot: FontSlot, body: UpdateFontWeightsInput) =>
    requestJson<{
      slot: FontSlot;
      font: CustomFontSlotConfig;
      fonts: CustomFontsSettings;
    }>(`/api/admin/fonts/${slot}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  deleteFont: (slot: FontSlot, expectedBundleId?: string) =>
    requestJson<{
      slot: FontSlot;
      deleted: true;
      fonts: CustomFontsSettings;
    }>(
      `/api/admin/fonts/${slot}${expectedBundleId === undefined ? "" : `?expectedBundleId=${encodeURIComponent(expectedBundleId)}`}`,
      {
        method: "DELETE",
      },
    ),

  getSecurityOverview: () => requestJson<AdminSecurityOverview>("/api/admin/account/security"),

  changePassword: (body: {
    currentPassword: string;
    newPassword: string;
    revokeOtherSessions?: boolean;
  }) =>
    requestJson<{ ok: true }>("/api/admin/account/password", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  listSessions: () =>
    requestJson<{ currentSessionId: string | null; sessions: AdminSessionItem[] }>(
      "/api/admin/account/sessions",
    ),

  revokeOtherSessions: () =>
    requestJson<{ ok: true }>("/api/admin/account/revoke-sessions", { method: "POST" }),

  listApiKeys: () => requestJson<{ apiKeys: AdminApiKeyItem[] }>("/api/admin/api-keys"),

  createApiKey: (body: { name: string; scopes: ApiKeyScope[]; expiresInDays?: number | null }) =>
    requestJson<{ apiKey: CreatedApiKeyItem }>("/api/admin/api-keys", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  deleteApiKey: (id: string) =>
    requestJson<{ deleted: true }>(`/api/admin/api-keys/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
};
