import type {
  AdminCommentsListResponse,
  AdminMediaItem,
  AdminModerateCommentResponse,
  AdminPostDetail,
  AdminPostRevisionDetail,
  AdminPostRevisionSummary,
  AdminPostRevisionsListResponse,
  AdminPostsListResponse,
  AdminReplyCommentResponse,
  AdminSecurityOverview,
  AdminSessionsResponse,
  AdminSettingsResponse,
  AdminTaxonomyResponse,
  CategorySummary,
  DiscardDraftResult,
  HealthResponse,
  PreviewResponse,
  RestorePostRevisionResponse,
  TagSummary,
} from "#shared/contracts";
import { isSafeAdminRedirect } from "#shared/lib/site";
import type {
  CreateCategoryInput,
  CreateMomentInput,
  CreatePageInput,
  CreatePostInput,
  CreatePostRevisionInput,
  CreateTagInput,
  CustomFontsSettings,
  DiscardDraftInput,
  FontSlot,
  ManualFontSlotConfig,
  Moment,
  PageDto,
  PublishPostInput,
  RestorePostRevisionInput,
  SetManualFontInput,
  SetupCompleteInput,
  SetupCompleteResponse,
  SetupStateResponse,
  SetupTestConnectionInput,
  SetupTestConnectionResponse,
  TiptapDoc,
  UpdateCategoryInput,
  UpdateMomentInput,
  UpdatePageInput,
  UpdatePostDraftInput,
  UpdateSiteSettingsInput,
  UpdateTagInput,
  WithdrawPostInput,
} from "#shared/schema";

export { isSafeAdminRedirect };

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
    (typeof location !== "undefined"
      ? `${location.pathname}${location.search}${location.hash}`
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

  discardPostDraft: (id: string, body: DiscardDraftInput = {}) =>
    requestJson<DiscardDraftResult>(`/api/admin/posts/${encodeURIComponent(id)}/discard-draft`, {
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

  listPostRevisions: (postId: string, limit?: number) => {
    const qs = limit !== undefined ? `?limit=${encodeURIComponent(String(limit))}` : "";
    return requestJson<AdminPostRevisionsListResponse>(
      `/api/admin/posts/${encodeURIComponent(postId)}/revisions${qs}`,
    );
  },

  createPostRevision: (postId: string, body: Partial<CreatePostRevisionInput> = {}) =>
    requestJson<{ revision: AdminPostRevisionSummary }>(
      `/api/admin/posts/${encodeURIComponent(postId)}/revisions`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),

  getPostRevision: (postId: string, revisionId: string) =>
    requestJson<{ revision: AdminPostRevisionDetail }>(
      `/api/admin/posts/${encodeURIComponent(postId)}/revisions/${encodeURIComponent(revisionId)}`,
    ),

  restorePostRevision: (postId: string, revisionId: string, body: RestorePostRevisionInput) =>
    requestJson<RestorePostRevisionResponse>(
      `/api/admin/posts/${encodeURIComponent(postId)}/revisions/${encodeURIComponent(revisionId)}/restore`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),

  deletePostRevision: (postId: string, revisionId: string) =>
    requestJson<{ deleted: true }>(
      `/api/admin/posts/${encodeURIComponent(postId)}/revisions/${encodeURIComponent(revisionId)}`,
      {
        method: "DELETE",
      },
    ),

  getTaxonomy: () => requestJson<AdminTaxonomyResponse>("/api/admin/taxonomy"),

  createCategory: (body: Partial<CreateCategoryInput> & { name: string }) =>
    requestJson<{ category: CategorySummary }>("/api/admin/categories", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateCategory: (id: string, body: UpdateCategoryInput) =>
    requestJson<{ category: CategorySummary }>(`/api/admin/categories/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  deleteCategory: (id: string) =>
    requestJson<{ deleted: true }>(`/api/admin/categories/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  createTag: (body: CreateTagInput) =>
    requestJson<{ tag: TagSummary }>("/api/admin/tags", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateTag: (id: string, body: UpdateTagInput) =>
    requestJson<{ tag: TagSummary }>(`/api/admin/tags/${encodeURIComponent(id)}`, {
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
    requestJson<AdminModerateCommentResponse>(`/api/admin/comments/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ action }),
    }),

  replyComment: (id: string, contentMd: string) =>
    requestJson<AdminReplyCommentResponse>(`/api/admin/comments/${encodeURIComponent(id)}/reply`, {
      method: "POST",
      body: JSON.stringify({ contentMd }),
    }),

  getSettings: () => requestJson<AdminSettingsResponse>("/api/admin/settings"),

  updateSettings: (patch: UpdateSiteSettingsInput) =>
    requestJson<AdminSettingsResponse>("/api/admin/settings", {
      method: "PUT",
      body: JSON.stringify(patch),
    }),

  setManualFont: (slot: FontSlot, body: SetManualFontInput) =>
    requestJson<{
      slot: FontSlot;
      font: ManualFontSlotConfig;
      fonts: CustomFontsSettings;
    }>(`/api/admin/fonts/${slot}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  reuseFont: (slot: FontSlot, sourceSlot: FontSlot) =>
    requestJson<{
      slot: FontSlot;
      font: ManualFontSlotConfig;
      fonts: CustomFontsSettings;
    }>(`/api/admin/fonts/${slot}/reuse`, {
      method: "POST",
      body: JSON.stringify({ sourceSlot }),
    }),

  deleteFont: (slot: FontSlot) =>
    requestJson<{
      slot: FontSlot;
      deleted: true;
      fonts: CustomFontsSettings;
    }>(`/api/admin/fonts/${slot}`, {
      method: "DELETE",
    }),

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

  listSessions: () => requestJson<AdminSessionsResponse>("/api/admin/account/sessions"),

  revokeOtherSessions: () =>
    requestJson<{ ok: true }>("/api/admin/account/revoke-sessions", { method: "POST" }),
};
