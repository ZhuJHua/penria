import type { CommentPolicySummary, PublicCommentItem } from "#shared/contracts";
import type { EngagementMessages } from "#shared/i18n";

export type FeedbackTone = "info" | "success" | "warning" | "error";

export interface CommentThreadData {
  root: PublicCommentItem;
  replies: PublicCommentItem[];
}

export interface ReplyTarget {
  rootId: string;
  replyToId: string;
  authorName: string;
}

export interface FormFieldErrors {
  authorName?: string;
  authorEmail?: string;
  authorUrl?: string;
  contentMd?: string;
}

export interface SubmitFeedback {
  tone: FeedbackTone;
  message: string;
  canRetryToken?: boolean;
}

export function generateClientSubmissionId(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function isSafeHttpUrl(url: string | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function parseRetrySeconds(
  res: Response,
  data: { retryAfter?: unknown; details?: unknown } | null,
): number | null {
  const fromDetails =
    data?.details && typeof data.details === "object" && "retryAfter" in data.details
      ? Number((data.details as { retryAfter?: unknown }).retryAfter)
      : Number.NaN;
  const fromBody = Number(data?.retryAfter);
  const fromHeader = Number(res.headers.get("retry-after"));
  for (const candidate of [fromBody, fromDetails, fromHeader]) {
    if (Number.isFinite(candidate) && candidate > 0) return Math.ceil(candidate);
  }
  return null;
}

export function buildThreads(
  approved: readonly PublicCommentItem[],
  pending: readonly PublicCommentItem[],
): CommentThreadData[] {
  const byId = new Map<string, PublicCommentItem>();
  for (const item of approved) byId.set(item.id, item);
  for (const item of pending) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }

  const all = [...byId.values()].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  const threadMap = new Map<string, CommentThreadData>();
  const orphans: PublicCommentItem[] = [];

  for (const item of all) {
    if (!item.rootId) {
      threadMap.set(item.id, { root: item, replies: [] });
    }
  }

  for (const item of all) {
    if (!item.rootId) continue;
    const parent = threadMap.get(item.rootId);
    if (parent) {
      parent.replies.push(item);
    } else {
      orphans.push(item);
    }
  }

  const threads = [...threadMap.values()];
  for (const orphan of orphans) {
    threads.push({ root: orphan, replies: [] });
  }
  return threads;
}

export function validateCommentForm(
  fields: {
    authorName: string;
    authorEmail: string;
    authorUrl: string;
    contentMd: string;
  },
  policy: CommentPolicySummary,
  messages: EngagementMessages,
): FormFieldErrors {
  const errors: FormFieldErrors = {};
  const name = fields.authorName.trim();
  const email = fields.authorEmail.trim();
  const url = fields.authorUrl.trim();
  const body = fields.contentMd.trim();

  if (!name) errors.authorName = messages.letterNameRequired;
  if (policy.requireEmail && !email) {
    errors.authorEmail = messages.letterEmailRequired;
  } else if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.authorEmail = messages.letterEmailInvalid;
  }
  if (url && !isSafeHttpUrl(url)) {
    errors.authorUrl = messages.letterWebsiteInvalid;
  }
  if (!body) errors.contentMd = messages.letterBodyRequired;
  return errors;
}
