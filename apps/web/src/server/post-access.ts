import { type CommentTarget, PostError } from "@penria/core";
import { unlockPostSchema } from "@penria/schema";
import { getAdmin, getClientIp, jsonError, noStoreJson, parseJsonBody, readCookie } from "./access";
import { getRuntime } from "./runtime";

const cookieName = (id: string) => `penria_unlock_${id}`;
export const unlockToken = (request: Request, id: string) =>
  readCookie(request.headers, cookieName(id)) ?? undefined;

export async function readerAccess(request: Request, target: CommentTarget) {
  const runtime = await getRuntime();
  const admin = await getAdmin(request.headers, { disableRefresh: true });
  const viewer = {
    isAdmin: !!admin,
    unlockToken: target.kind === "post" ? unlockToken(request, target.id) : undefined,
  };
  if (target.kind === "page") {
    const page = await runtime.repositories.pages.getById(target.id);
    if (page?.status !== "published") return jsonError("not_found", 404);
    return { viewer, admin, allowComments: page.allowComments, likeCount: 0, restricted: !!admin };
  }
  await runtime.posts.reconcileScheduledIfDue();
  const post = await runtime.repositories.posts.findById(target.id);
  const access = runtime.postAccess.resolveAccess(post, viewer);
  if (!post || access.kind === "missing") return jsonError("post_not_found", 404);
  if (access.kind === "locked") return jsonError("password_required", 403);
  return {
    viewer,
    admin,
    allowComments: post.allowComments,
    likeCount: post.likeCount,
    restricted: !!admin || post.visibility !== "public" || !!post.passwordHash,
  };
}

export async function handleUnlock(request: Request, id: string) {
  const runtime = await getRuntime();
  const body = await parseJsonBody(request, unlockPostSchema);
  if (!body.ok) return body.response;
  const post = await runtime.repositories.posts.findById(id);
  if (!post || runtime.postAccess.resolveAccess(post).kind !== "locked")
    return jsonError("post_not_found", 404);
  let result: Awaited<ReturnType<typeof runtime.postAccess.unlock>>;
  try {
    result = await runtime.postAccess.unlock(post.id, body.data.password, async () => {
      const limit = await runtime
        .rateLimit("unlock", `${post.id}:${getClientIp(request) || "unknown"}`, 5, 60_000)
        .catch(() => null);
      if (!limit?.allowed)
        throw new PostError("rate_limited", 429, "Too many attempts", {
          retryAfter: limit?.retryAfterSeconds ?? 60,
        });
    });
  } catch (error) {
    if (error instanceof PostError && error.code === "rate_limited")
      return jsonError("rate_limited", 429, undefined, undefined, {
        "Retry-After": String(error.details?.retryAfter),
      });
    if (error instanceof PostError && error.code === "service_busy") {
      return jsonError("service_busy", 503, error.message, undefined, { "Retry-After": "5" });
    }
    throw error;
  }
  if (!result) return jsonError("invalid_password", 403);
  const secure =
    request.url.startsWith("https://") || runtime.config.server.baseUrl.startsWith("https://")
      ? "; Secure"
      : "";
  return noStoreJson({ ok: true }, 200, {
    "Set-Cookie": `${cookieName(post.id)}=${result.token}; Path=/; Max-Age=${Math.floor((result.expiresAt - Date.now()) / 1000)}; HttpOnly; SameSite=Lax${secure}`,
  });
}
