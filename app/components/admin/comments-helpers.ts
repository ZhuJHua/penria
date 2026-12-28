import type { AdminCommentDTO } from "#shared/contracts";
import { type Locale, t } from "#shared/i18n/admin";
import { AdminApiError, adminApi } from "~/utils/admin-api";

export type CommentStatusTab = AdminCommentDTO["status"];
export type ModerationAction = Parameters<typeof adminApi.moderateComment>[1];

export function replyPrompt(locale: Locale, status: CommentStatusTab) {
  const pending = status === "pending";
  return {
    notice: pending ? t(locale, "adminLetterReplyPendingNotice") : undefined,
    submit: t(locale, pending ? "adminLetterApproveAndReply" : "adminLetterPublishReply"),
  };
}

export function shouldConfirmReplyDiscard(
  target: string | null,
  text: string,
  affectedId = target,
) {
  return target !== null && target === affectedId && text.trim() !== "";
}

export function commentSessionNotice(expired: boolean, hasList: boolean) {
  if (!expired) return null;
  return hasList ? "inline" : "standalone";
}

export async function fetchCommentPage(filter: { current: CommentStatusTab }) {
  const status = filter.current;
  try {
    const data = await adminApi.listComments({ status });
    if (status === filter.current) return { state: "ready", data } as const;
  } catch (error) {
    if (status !== filter.current) return;
    return error instanceof AdminApiError && error.status === 401
      ? ({ state: "unauthorized" } as const)
      : ({ state: "error" } as const);
  }
}
