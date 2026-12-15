import { PostError } from "@penria/core";
import { hasRenderedMath } from "@penria/editor/renderer";
import {
  createPostSchema,
  discardDraftSchema,
  previewPostSchema,
  publishPostSchema,
  setLikeSchema,
  updatePostDraftSchema,
  withdrawPostSchema,
} from "@penria/schema";
import {
  getClientIp,
  getOrCreateVisitorToken,
  jsonError,
  noStoreJson,
  parseJsonBody,
  withAdmin,
} from "./access";
import { readerAccess } from "./post-access";
import { getRuntime } from "./runtime";

export function mapPostError(error: unknown): Response {
  if (error instanceof PostError) {
    return jsonError(error.code, error.status, error.message, error.details);
  }
  throw error;
}

export async function getFrontPageData(page: number) {
  const runtime = await getRuntime();
  return runtime.posts.getFrontPage({ page, pageSize: 6 });
}

interface PublicSiteStats {
  totalPosts: number;
  totalComments: number;
  latestActivityAt: string | null;
}

export async function getPublicSiteStats(): Promise<PublicSiteStats> {
  const runtime = await getRuntime();
  const [postStats, commentStats, latestMomentAt] = await Promise.all([
    runtime.posts.getPublishedStats(),
    runtime.comments.getPublicApprovedStats(),
    runtime.moments.getLatestPublicAt(),
  ]);
  const timestamps = [
    postStats.latestPublishedAt,
    commentStats.latestCommentAt,
    latestMomentAt,
  ].filter((value): value is string => Boolean(value));
  const latestActivityAt = timestamps.sort().at(-1) ?? null;
  return {
    totalPosts: postStats.totalPosts,
    totalComments: commentStats.totalComments,
    latestActivityAt,
  };
}

export async function getArchiveData() {
  const runtime = await getRuntime();
  await runtime.posts.reconcileScheduledIfDue();
  const rows = await runtime.repositories.posts.listPublishedSummaries({
    includeLocked: true,
    orderBy: "chronological",
  });
  const grouped = Map.groupBy(
    rows.map(({ slug, title, passwordProtected, publishedAt, createdAt }) => ({
      slug,
      title,
      passwordProtected,
      publishedAt: (publishedAt ?? createdAt).toISOString(),
    })),
    (post) => post.publishedAt.slice(0, 7),
  );
  return { groups: Array.from(grouped, ([month, posts]) => ({ month, posts })) };
}

export async function getCategoryPageData(slug: string) {
  const runtime = await getRuntime();
  return runtime.posts.listPublicByCategorySlug(slug);
}

export async function getTagPageData(slug: string) {
  const runtime = await getRuntime();
  return runtime.posts.listPublicByTagSlug(slug);
}

export async function handleRecordView(request: Request, postId: string) {
  const access = await readerAccess(request, { kind: "post", id: postId });
  if (access instanceof Response) return access;
  const runtime = await getRuntime();
  const visitor = await getOrCreateVisitorToken(request.headers);
  return noStoreJson(
    await runtime.engagement.recordView(
      postId,
      visitor.token,
      getClientIp(request),
      request.headers.get("user-agent") ?? "",
      access.viewer,
    ),
    200,
    visitor.setCookie ? { "Set-Cookie": visitor.setCookie } : undefined,
  );
}

export async function handleLike(request: Request, postId: string) {
  const access = await readerAccess(request, { kind: "post", id: postId });
  if (access instanceof Response) return access;
  const runtime = await getRuntime();
  const visitor = await getOrCreateVisitorToken(request.headers);
  const headers = visitor.setCookie ? { "Set-Cookie": visitor.setCookie } : undefined;
  if (request.method === "GET")
    return noStoreJson(
      {
        liked: await runtime.engagement.hasLiked(postId, visitor.token, access.viewer),
        likeCount: access.likeCount,
      },
      200,
      headers,
    );
  const body = await parseJsonBody(request, setLikeSchema);
  if (!body.ok) return body.response;
  const result = await runtime.engagement.setLike(
    postId,
    visitor.token,
    body.data.liked,
    access.viewer,
  );
  return result ? noStoreJson(result, 200, headers) : jsonError("post_not_found", 404);
}

export function handleAdminListPosts(request: Request): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const url = new URL(request.url);
    const rawStatus = url.searchParams.get("status") ?? "all";
    const status = (
      ["all", "published", "draft", "scheduled", "archived"].includes(rawStatus) ? rawStatus : "all"
    ) as "all" | "published" | "draft" | "scheduled" | "archived";
    const search = url.searchParams.get("q") ?? "";
    return noStoreJson(await runtime.posts.listAdmin({ status, search }));
  });
}

export function handleAdminCreatePost(request: Request): Promise<Response> {
  return withAdmin(request, async ({ admin, runtime }) => {
    const body = await parseJsonBody(request, createPostSchema);
    if (!body.ok) return body.response;
    const idempotencyKey = request.headers.get("x-idempotency-key")?.trim() || undefined;
    try {
      const { post, replayed, initialVersion, initialDraftVersion } =
        await runtime.posts.createWithIdempotency(admin.id, body.data, idempotencyKey);
      return noStoreJson(
        replayed ? { post, initialVersion, initialDraftVersion } : { post },
        replayed ? 200 : 201,
      );
    } catch (error) {
      return mapPostError(error);
    }
  });
}

export function handleAdminGetPost(request: Request, id: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const post = await runtime.posts.getAdminById(id);
    return post ? noStoreJson({ post }) : jsonError("not_found", 404, "Post not found");
  });
}

export function handleAdminSaveDraft(request: Request, id: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const body = await parseJsonBody(request, updatePostDraftSchema);
    if (!body.ok) return body.response;
    try {
      return noStoreJson({ post: await runtime.posts.saveDraft(id, body.data) });
    } catch (error) {
      return mapPostError(error);
    }
  });
}

export function handleAdminPublishPost(request: Request, id: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const parsed = await parseJsonBody(request, publishPostSchema, { allowEmpty: true });
    if (!parsed.ok) return parsed.response;
    try {
      return noStoreJson({ post: await runtime.posts.publish(id, parsed.data) });
    } catch (error) {
      return mapPostError(error);
    }
  });
}

export function handleAdminWithdrawPost(request: Request, id: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const parsed = await parseJsonBody(request, withdrawPostSchema, { allowEmpty: true });
    if (!parsed.ok) return parsed.response;
    try {
      return noStoreJson({ post: await runtime.posts.withdraw(id, parsed.data) });
    } catch (error) {
      return mapPostError(error);
    }
  });
}

export function handleAdminDiscardDraft(request: Request, id: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const parsed = await parseJsonBody(request, discardDraftSchema, { allowEmpty: true });
    if (!parsed.ok) return parsed.response;
    try {
      return noStoreJson(await runtime.posts.discardDraft(id, parsed.data));
    } catch (error) {
      return mapPostError(error);
    }
  });
}

export function handleAdminDeletePost(request: Request, id: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const deleted = await runtime.posts.delete(id);
    return deleted ? noStoreJson({ deleted: true }) : jsonError("not_found", 404, "Post not found");
  });
}

export function handleAdminPreviewPost(request: Request): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const body = await parseJsonBody(request, previewPostSchema);
    if (!body.ok) return body.response;
    const rendered = await runtime.posts.renderPreview(body.data.contentJson, body.data.title);
    return noStoreJson({
      html: rendered.html,
      hasMath: hasRenderedMath(rendered.html),
      toc: rendered.toc,
      wordCount: rendered.wordCount,
      readingTimeMinutes: rendered.readingTimeMinutes,
    });
  });
}
