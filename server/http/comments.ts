import type {
  AdminModerateCommentResponse,
  AdminReplyCommentResponse,
} from "../../shared/contracts";
import {
  adminReplyCommentSchema,
  createCommentSchema,
  moderateCommentSchema,
} from "../../shared/schema";
import type { CommentTarget } from "../core";
import { CommentError } from "../core";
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

function mapCommentError(error: unknown): Response {
  if (error instanceof CommentError) {
    const extraHeaders = error.retryAfter ? { "Retry-After": String(error.retryAfter) } : undefined;
    return jsonError(error.code, error.status, error.message, undefined, extraHeaders);
  }
  throw error;
}

export async function handleGetPublicComments(request: Request, target: CommentTarget) {
  const access = await readerAccess(request, target);
  if (access instanceof Response) return access;
  const runtime = await getRuntime();
  const comments = await runtime.comments.listPublic(target, access.viewer);
  return Response.json(
    { comments, allowComments: access.allowComments },
    {
      headers: {
        "Cache-Control": access.restricted
          ? "private, no-store"
          : "public, max-age=0, must-revalidate",
        Vary: "Cookie",
      },
    },
  );
}

export async function handleGetMyPendingComments(request: Request, target: CommentTarget) {
  const access = await readerAccess(request, target);
  if (access instanceof Response) return access;
  const runtime = await getRuntime();
  const visitor = await getOrCreateVisitorToken(request.headers);
  const [comments, liked] = await Promise.all([
    runtime.comments.listMinePending(target, visitor.token, access.viewer),
    target.kind === "post"
      ? runtime.engagement.hasLiked(target.id, visitor.token, access.viewer)
      : undefined,
  ]);
  return noStoreJson(
    {
      comments,
      liked,
      formToken: runtime.comments.issueFormToken(target),
      turnstileSiteKey: runtime.config.auth.turnstile?.siteKey ?? null,
    },
    200,
    visitor.setCookie ? { "Set-Cookie": visitor.setCookie } : undefined,
  );
}

export async function handleSubmitComment(request: Request, target: CommentTarget) {
  const access = await readerAccess(request, target);
  if (access instanceof Response) return access;
  const body = await parseJsonBody(request, createCommentSchema);
  if (!body.ok) return body.response;
  const runtime = await getRuntime();
  const visitor = await getOrCreateVisitorToken(request.headers);
  try {
    const result = await runtime.comments.submit({
      target,
      input: body.data,
      clientIp: getClientIp(request),
      visitorToken: visitor.token,
      adminUser: access.admin,
      unlockToken: access.viewer.unlockToken,
    });
    return noStoreJson(
      result,
      201,
      visitor.setCookie ? { "Set-Cookie": visitor.setCookie } : undefined,
    );
  } catch (error) {
    return mapCommentError(error);
  }
}

export function handleAdminListComments(request: Request): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const url = new URL(request.url);
    const rawStatus = url.searchParams.get("status");
    const status =
      rawStatus === "pending" || rawStatus === "approved" || rawStatus === "spam"
        ? rawStatus
        : undefined;
    return noStoreJson(
      await runtime.comments.listAdmin({
        status,
        postId: url.searchParams.get("postId") ?? undefined,
        pageId: url.searchParams.get("pageId") ?? undefined,
      }),
    );
  });
}

export function handleAdminModerateComment(request: Request, id: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const body = await parseJsonBody(request, moderateCommentSchema);
    if (!body.ok) return body.response;
    try {
      const updated = await runtime.comments.moderate(id, body.data);
      return noStoreJson({
        id: updated.id,
        status: updated.status,
      } satisfies AdminModerateCommentResponse);
    } catch (error) {
      return mapCommentError(error);
    }
  });
}

export function handleAdminReplyComment(request: Request, id: string): Promise<Response> {
  return withAdmin(request, async ({ admin, runtime }) => {
    const body = await parseJsonBody(request, adminReplyCommentSchema);
    if (!body.ok) return body.response;
    try {
      const result = await runtime.comments.replyAsAuthor(
        id,
        { id: admin.id, name: admin.name, email: admin.email },
        body.data,
      );
      return noStoreJson(
        {
          reply: {
            id: result.reply.id,
            postId: result.reply.postId,
            pageId: result.reply.pageId,
            rootId: result.reply.rootId,
            replyToId: result.reply.replyToId,
            isAuthor: result.reply.isAuthor,
            authorName: result.reply.authorName,
            contentMd: result.reply.contentMd,
            contentHtml: result.reply.contentHtml,
            status: result.reply.status,
            createdAt: result.reply.createdAt.toISOString(),
          },
          parentApproved: result.parentApproved,
        } satisfies AdminReplyCommentResponse,
        201,
      );
    } catch (error) {
      return mapCommentError(error);
    }
  });
}
