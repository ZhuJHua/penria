import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { countCommentLinks, renderCommentMarkdown } from "@penria/editor/renderer";
import type { CommentTarget, CommentTargetDto } from "@penria/schema";
import {
  type AdminReplyCommentInput,
  adminReplyCommentSchema,
  type CreateCommentInput,
  createCommentSchema,
  type ModerateCommentInput,
  moderateCommentSchema,
} from "@penria/schema";
import type { Comment, Repositories } from "../db/repositories/types";
import { CommentError } from "../errors";
import type { RateLimiter } from "../providers/cache/rate-limit";
import { NOOP_PUBLIC_READ_CACHE, type PublicReadCache } from "../providers/cache/read-cache";
import { type PostViewer, resolveAccess } from "./post-access";
import type { SettingsService } from "./settings";

type TargetInput = CommentTarget | string;
function asTarget(value: TargetInput): CommentTarget {
  return typeof value === "string" ? { kind: "post", id: value } : value;
}
function targetKey(value: TargetInput) {
  const { kind, id } = asTarget(value);
  return `${kind}:${id}`;
}
function targetOf(row: Comment): CommentTarget {
  return row.postId !== null ? { kind: "post", id: row.postId } : { kind: "page", id: row.pageId! };
}

export { CommentError };

const DEFAULT_MIN_SUBMIT_MS = 2000;
const DEFAULT_MAX_TOKEN_AGE_MS = 6 * 60 * 60 * 1000;
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const MODERATION_STATUS = {
  approve: "approved",
  spam: "spam",
  restore: "pending",
  delete: "deleted",
} as const satisfies Record<ModerateCommentInput["action"], Comment["status"]>;

export interface PublicCommentDTO extends Omit<CommentTargetDto, "targetTitle" | "targetSlug"> {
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

export type TurnstileVerifier = (token: string, clientIp: string) => Promise<boolean>;

export interface CommentServiceOptions {
  turnstileSecretKey?: string;
  verifyTurnstile?: TurnstileVerifier;
  minSubmitMs?: number;
  maxTokenAgeMs?: number;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
  readCache?: PublicReadCache;
}

export function maskEmail(email: string | null | undefined): string {
  if (!email) return "";
  const [local, host] = email.trim().split("@");
  if (!local || !host) return "";
  const [domain, ...rest] = host.split(".");
  return `${local[0] ?? "*"}***@${domain?.[0] ?? "*"}***${rest.length ? `.${rest.at(-1)}` : ""}`;
}

export function maskWebsite(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^[^.]+/, (part) => `${part[0] ?? "*"}***`);
  } catch {
    return "";
  }
}

async function defaultVerifyTurnstile(
  secretKey: string,
  token: string,
  clientIp: string,
): Promise<boolean> {
  try {
    const body = new URLSearchParams({ secret: secretKey, response: token });
    if (clientIp) body.set("remoteip", clientIp);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

export class CommentService {
  private readonly minSubmitMs: number;
  private readonly maxTokenAgeMs: number;
  private readonly rateLimitMax: number;
  private readonly rateLimitWindowMs: number;
  private readonly turnstileVerifier?: TurnstileVerifier;
  private readonly readCache: PublicReadCache;

  constructor(
    private readonly repositories: Repositories,
    private readonly settings: SettingsService,
    private readonly rateLimit: RateLimiter,
    private readonly secret: string,
    options: CommentServiceOptions = {},
  ) {
    this.minSubmitMs = options.minSubmitMs ?? DEFAULT_MIN_SUBMIT_MS;
    this.maxTokenAgeMs = options.maxTokenAgeMs ?? DEFAULT_MAX_TOKEN_AGE_MS;
    this.rateLimitMax = options.rateLimitMax ?? RATE_LIMIT_MAX;
    this.rateLimitWindowMs = options.rateLimitWindowMs ?? RATE_LIMIT_WINDOW_MS;
    this.readCache = options.readCache ?? NOOP_PUBLIC_READ_CACHE;
    if (options.verifyTurnstile) {
      this.turnstileVerifier = options.verifyTurnstile;
    } else if (options.turnstileSecretKey) {
      const key = options.turnstileSecretKey;
      this.turnstileVerifier = (token, ip) => defaultVerifyTurnstile(key, token, ip);
    }
  }

  private hmac(purpose: string, value: string): string {
    return createHmac("sha256", this.secret).update(`${purpose}:${value}`).digest("hex");
  }

  hashVisitorToken(rawToken: string): string {
    return this.hmac("visitor", rawToken);
  }

  hashIp(clientIp: string): string {
    return this.hmac("ip", clientIp);
  }

  private ipMatchHashes(clientIp: string): string[] {
    const version = isIP(clientIp);
    const hashes = [this.hashIp(clientIp)];
    if (version === 4) {
      hashes.push(this.hashIp(`::ffff:${clientIp}`), this.hashIp(`[::ffff:${clientIp}]`));
    } else if (version === 6) {
      hashes.push(this.hashIp(`[${clientIp}]`));
    }
    return hashes;
  }

  issueFormToken(postId: TargetInput, nowMs = Date.now()): string {
    const payload = `${targetKey(postId)}.${nowMs}`;
    const sig = createHmac("sha256", this.secret)
      .update(`comment-form:${payload}`)
      .digest("base64url");
    return `${nowMs}.${sig}`;
  }

  verifyFormToken(
    postId: TargetInput,
    token: string | undefined,
    nowMs = Date.now(),
  ): "ok" | "invalid" | "too_fast" {
    if (!token) return "invalid";
    const dot = token.indexOf(".");
    if (dot <= 0) return "invalid";
    const tsStr = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const issuedAt = Number(tsStr);
    if (!Number.isSafeInteger(issuedAt) || issuedAt <= 0) return "invalid";
    const expected = createHmac("sha256", this.secret)
      .update(`comment-form:${targetKey(postId)}.${issuedAt}`)
      .digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return "invalid";
    const elapsed = nowMs - issuedAt;
    if (elapsed > this.maxTokenAgeMs) return "invalid";
    if (elapsed < this.minSubmitMs) return "too_fast";
    return "ok";
  }

  private toPublicDTO(
    comment: Comment,
    gravatarEnabled: boolean,
    authorLookup: ReadonlyMap<string, string>,
  ): PublicCommentDTO {
    const target = targetOf(comment);
    return {
      id: comment.id,
      postId: comment.postId,
      pageId: comment.pageId,
      targetKind: target.kind,
      targetId: target.id,
      rootId: comment.rootId,
      replyToId: comment.replyToId,
      replyToAuthorName: comment.replyToId ? (authorLookup.get(comment.replyToId) ?? null) : null,
      isAuthor: comment.isAuthor,
      authorName: comment.authorName,
      authorUrl: comment.authorUrl,
      avatarHash: gravatarEnabled ? comment.authorEmailHash : null,
      contentHtml: comment.contentHtml,
      status: comment.status === "pending" ? "pending" : "approved",
      createdAt: comment.createdAt.toISOString(),
    };
  }

  private async readable(target: CommentTarget, viewer: PostViewer, now = new Date()) {
    if (target.kind === "page") {
      const page = await this.repositories.pages.getById(target.id);
      return page?.status === "published" ? page : null;
    }
    const post = await this.repositories.posts.findById(target.id);
    return resolveAccess(post, viewer, this.secret, now).kind === "readable" ? post : null;
  }

  async getPublicApprovedStats(now = new Date()): Promise<{
    totalComments: number;
    latestCommentAt: string | null;
  }> {
    const stats = await this.repositories.comments.getPublicApprovedStats(now);
    return {
      totalComments: stats.totalComments,
      latestCommentAt: stats.latestCommentAt?.toISOString() ?? null,
    };
  }

  async listPublic(
    value: string,
    viewer?: PostViewer,
  ): Promise<(PublicCommentDTO & { postId: string })[]>;
  async listPublic(value: CommentTarget, viewer?: PostViewer): Promise<PublicCommentDTO[]>;
  async listPublic(value: TargetInput, viewer: PostViewer = {}): Promise<PublicCommentDTO[]> {
    const target = asTarget(value);
    if (!(await this.readable(target, viewer))) return [];
    const [{ comments: commentSettings }, rows] = await Promise.all([
      this.settings.get(),
      this.repositories.comments.listApproved(target),
    ]);
    const authorLookup = new Map(rows.map((r) => [r.id, r.authorName]));
    return rows.map((row) => this.toPublicDTO(row, commentSettings.gravatarEnabled, authorLookup));
  }

  async listMinePending(
    value: TargetInput,
    visitorToken: string | null,
    viewer: PostViewer = {},
  ): Promise<PublicCommentDTO[]> {
    const target = asTarget(value);
    if (!visitorToken || !(await this.readable(target, viewer))) return [];
    const tokenHash = this.hashVisitorToken(visitorToken);
    const [{ comments: commentSettings }, pending] = await Promise.all([
      this.settings.get(),
      this.repositories.comments.listPendingByVisitor(target, tokenHash),
    ]);
    if (!pending.length) return [];
    const approved = await this.repositories.comments.listApproved(target);
    const authorLookup = new Map<string, string>();
    for (const row of [...approved, ...pending]) authorLookup.set(row.id, row.authorName);
    return pending.map((row) =>
      this.toPublicDTO(row, commentSettings.gravatarEnabled, authorLookup),
    );
  }

  private async lookupIdempotentComment(
    scopeKey: string,
    requestHash: string,
    target: CommentTarget,
    gravatarEnabled: boolean,
    now: Date,
  ): Promise<{ comment: PublicCommentDTO; pending: boolean } | null> {
    const record = await this.repositories.idempotency.get(scopeKey, now);
    if (!record) return null;
    if (record.requestHash !== requestHash) {
      throw new CommentError(
        "comment_idempotency_mismatch",
        409,
        "Submission payload differs for existing submission ID",
      );
    }
    const commentId = (record.responseJson as { commentId?: string } | null)?.commentId;
    const existing = commentId ? await this.repositories.comments.findById(commentId) : undefined;
    if (
      !existing ||
      targetKey(targetOf(existing)) !== targetKey(target) ||
      existing.status === "deleted" ||
      existing.status === "spam"
    ) {
      throw new CommentError(
        "comment_already_processed",
        409,
        "This comment submission was already processed",
      );
    }
    const authorLookup = new Map<string, string>();
    if (existing.replyToId) {
      const parent = await this.repositories.comments.findById(existing.replyToId);
      if (parent) authorLookup.set(parent.id, parent.authorName);
    }
    return {
      comment: this.toPublicDTO(existing, gravatarEnabled, authorLookup),
      pending: existing.status === "pending",
    };
  }

  async submit(
    params: ({ postId: string; target?: never } | { target: CommentTarget; postId?: never }) & {
      unlockToken?: string;
      input: CreateCommentInput;
      clientIp: string;
      visitorToken: string;
      adminUser?: { id: string; name: string; email: string } | null;
      nowMs?: number;
    },
  ): Promise<{ comment: PublicCommentDTO; pending: boolean }> {
    const data = createCommentSchema.parse(params.input);
    const target = params.target ?? asTarget(params.postId);
    const viewer = { isAdmin: Boolean(params.adminUser), unlockToken: params.unlockToken };
    const preNow = new Date(params.nowMs ?? Date.now());
    const initialPost = await this.readable(target, viewer, preNow);
    if (!initialPost) throw new CommentError("post_not_found", 404, "Comment target not found");
    if (!initialPost.allowComments) {
      throw new CommentError("comments_closed", 403, "Comments are closed");
    }

    const isAdmin = Boolean(params.adminUser);
    const preCfg = (await this.settings.get()).comments;
    const ipHash = params.clientIp ? this.hashIp(params.clientIp) : null;
    const ipMatchHashes = params.clientIp ? this.ipMatchHashes(params.clientIp) : [];
    const visitorTokenHash = this.hashVisitorToken(params.visitorToken);
    const idempotencyActor = isAdmin ? `admin:${params.adminUser!.id}` : visitorTokenHash;
    const idempotencyScope = data.clientSubmissionId
      ? `comment:${idempotencyActor}:${target.kind === "post" ? target.id : targetKey(target)}:${data.clientSubmissionId}`
      : null;
    const commentRequestHash = idempotencyScope
      ? createHash("sha256")
          .update(
            JSON.stringify({
              ...(target.kind === "post" ? { postId: target.id } : { target }),
              authorName: isAdmin ? params.adminUser!.name : data.authorName,
              authorEmail: isAdmin ? params.adminUser!.email : (data.authorEmail ?? null),
              authorUrl: data.authorUrl ?? null,
              contentMd: data.contentMd,
              rootId: data.rootId ?? null,
              replyToId: data.replyToId ?? null,
            }),
          )
          .digest("hex")
      : null;

    if (idempotencyScope && commentRequestHash) {
      const replayed = await this.lookupIdempotentComment(
        idempotencyScope,
        commentRequestHash,
        target,
        preCfg.gravatarEnabled,
        preNow,
      );
      if (replayed) return replayed;
    }

    if (!isAdmin) {
      if (data.websiteTrap && data.websiteTrap.trim().length > 0) {
        throw new CommentError("spam_detected", 400, "Submission rejected");
      }
      const tokenCheck = this.verifyFormToken(target, data.renderToken, params.nowMs);
      if (tokenCheck === "invalid") {
        throw new CommentError("invalid_form_token", 400, "Invalid or expired form token");
      }
      if (tokenCheck === "too_fast") {
        throw new CommentError("submitted_too_fast", 400, "Please wait a moment before submitting");
      }

      if (ipHash) {
        if (ipMatchHashes.some((hash) => preCfg.blockedIpHashes.includes(hash))) {
          throw new CommentError("ip_blocked", 403, "Submissions from this network are blocked");
        }
        const nowMs = params.nowMs ?? Date.now();
        const rl = await this.rateLimit(
          "comment",
          ipHash,
          this.rateLimitMax,
          this.rateLimitWindowMs,
          nowMs,
        );
        if (!rl.allowed) {
          throw new CommentError(
            "rate_limited",
            429,
            "Too many comments submitted recently",
            rl.retryAfterSeconds,
          );
        }
      }

      if (this.turnstileVerifier) {
        if (!data.turnstileToken) {
          throw new CommentError("turnstile_failed", 400, "Human verification required");
        }
        const ok = await this.turnstileVerifier(data.turnstileToken, params.clientIp);
        if (!ok) {
          throw new CommentError("turnstile_failed", 400, "Human verification failed");
        }
      }
    }

    const linkCount = isAdmin ? 0 : countCommentLinks(data.contentMd) + (data.authorUrl ? 1 : 0);
    const renderedHtml = renderCommentMarkdown(data.contentMd);
    const email = isAdmin ? params.adminUser!.email : (data.authorEmail ?? null);
    const authorEmailHash = email
      ? createHash("sha256").update(email.trim().toLowerCase()).digest("hex")
      : null;

    // Re-verify live post visibility/allowComments + current comment policy & insert atomically
    // inside one DB transaction (closes any TOCTOU gap across Turnstile).
    const created = await this.repositories.comments.createAtomic({
      target,
      canReadPost: (post) =>
        resolveAccess(post, viewer, this.secret, new Date(params.nowMs ?? Date.now())).kind ===
        "readable",
      data,
      adminUser: params.adminUser,
      visitorTokenHash,
      ipHash,
      ipMatchHashes,
      authorEmail: email,
      authorEmailHash,
      renderedHtml,
      linkCount,
      idempotency:
        idempotencyScope && commentRequestHash
          ? { scopeKey: idempotencyScope, requestHash: commentRequestHash }
          : undefined,
      resolveSettings: (stored) => this.settings.resolveFromRaw(stored),
      now: new Date(params.nowMs ?? Date.now()),
    });

    if (created.comment.status === "approved") {
      await this.readCache.invalidate("posts", "pages");
    }

    const authorLookup = new Map<string, string>();
    if (created.comment.replyToId && created.replyToAuthorName) {
      authorLookup.set(created.comment.replyToId, created.replyToAuthorName);
    }

    return {
      comment: this.toPublicDTO(created.comment, created.gravatarEnabled, authorLookup),
      pending: created.comment.status === "pending",
    };
  }

  async listAdmin(
    filter: { status?: "pending" | "approved" | "spam"; postId?: string; pageId?: string } = {},
  ): Promise<{
    comments: AdminCommentDTO[];
    counts: { pending: number; approved: number; spam: number };
  }> {
    const [counts, rows, allActive] = await Promise.all([
      this.repositories.comments.countByStatus(),
      this.repositories.comments.listAdmin(filter),
      this.repositories.comments.listAllActive(),
    ]);
    const authorLookup = new Map(allActive.map((c) => [c.id, c.authorName]));
    const items: AdminCommentDTO[] = rows.map((row) => {
      return {
        id: row.id,
        postId: row.postId,
        pageId: row.pageId,
        targetKind: row.targetKind,
        targetId: row.targetId,
        targetTitle: row.targetTitle,
        targetSlug: row.targetSlug,
        postTitle: row.targetTitle,
        postSlug: row.targetSlug,
        postStatus: row.targetStatus,
        rootId: row.rootId,
        replyToId: row.replyToId,
        replyToAuthorName: row.replyToId ? (authorLookup.get(row.replyToId) ?? null) : null,
        isAuthor: row.isAuthor,
        authorName: row.authorName,
        authorUrl: row.authorUrl,
        emailMask: maskEmail(row.authorEmail),
        websiteMask: maskWebsite(row.authorUrl),
        contentMd: row.contentMd,
        contentHtml: row.contentHtml,
        status: row.status as "pending" | "approved" | "spam",
        createdAt: row.createdAt.toISOString(),
      };
    });

    return { comments: items, counts };
  }

  async moderate(id: string, rawInput: ModerateCommentInput): Promise<Comment> {
    const { action } = moderateCommentSchema.parse(rawInput);
    const existing = await this.repositories.comments.findById(id);
    if (!existing || existing.status === "deleted") {
      throw new CommentError("comment_not_found", 404, "Comment not found");
    }
    const updated = (await this.repositories.comments.updateStatus(id, MODERATION_STATUS[action]))!;
    await this.readCache.invalidate("posts", "pages");
    return updated;
  }

  async replyAsAuthor(
    parentId: string,
    adminUser: { id: string; name: string; email: string },
    rawInput: AdminReplyCommentInput,
  ): Promise<{ reply: Comment; parentApproved: boolean }> {
    const { contentMd } = adminReplyCommentSchema.parse(rawInput);
    const authorEmailHash = createHash("sha256")
      .update(adminUser.email.trim().toLowerCase())
      .digest("hex");
    const result = await this.repositories.comments.replyAsAuthor(parentId, {
      userId: adminUser.id,
      isAuthor: true,
      authorName: adminUser.name,
      authorEmail: adminUser.email,
      authorEmailHash,
      authorUrl: null,
      visitorTokenHash: null,
      ipHash: null,
      contentMd,
      contentHtml: renderCommentMarkdown(contentMd),
      status: "approved",
    });
    if (!result) {
      throw new CommentError("comment_not_found", 404, "Parent comment not found");
    }
    await this.readCache.invalidate("posts", "pages");
    return result;
  }
}
