import { Check, Inbox, RefreshCw, Send, ShieldAlert, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  AdminApiError,
  type AdminCommentItem,
  type AdminCommentsListResponse,
  adminApi,
} from "@/components/admin/api";
import { SessionExpiredNotice } from "@/components/admin/session-notice";
import {
  ActionMenu,
  type ActionMenuEntry,
  Button,
  ConfirmDialog,
  FeedbackNote,
  Field,
  FilterTabs,
  getFieldDescribedBy,
  Icon,
  SemanticStamp,
  useSite,
} from "@/components/ui";
import { formatIsoDate, type Locale, t, tf } from "@/i18n";
import type { PageData } from "@/lib/site";
import { AdminAppProvider } from "./admin-app-provider";

type CommentStatusTab = AdminCommentItem["status"];
type ModerationAction = Parameters<typeof adminApi.moderateComment>[1];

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

function AdminCommentsPage() {
  const { locale, toast } = useSite();

  const [status, setStatus] = useState<CommentStatusTab>("pending");
  const statusFilterRef = useRef(status);
  const [data, setData] = useState<AdminCommentsListResponse | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error" | "unauthorized">(
    "loading",
  );
  const [busy, setBusy] = useState(false);

  const [replyTarget, setReplyTarget] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [replyError, setReplyError] = useState<string | null>(null);
  const [pendingSwitchAction, setPendingSwitchAction] = useState<(() => void) | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    comment: AdminCommentItem;
    nextFocusId: string | null;
  } | null>(null);

  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);
  const pendingFocusCommentIdRef = useRef<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadComments = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoadState("loading");
    const page = await fetchCommentPage(statusFilterRef);
    if (!page || !mountedRef.current || seq !== reqSeqRef.current) return;
    setLoadState(page.state);
    if (page.state !== "ready") return;
    setData(page.data);
    if (pendingFocusCommentIdRef.current) {
      const focusId = pendingFocusCommentIdRef.current;
      pendingFocusCommentIdRef.current = null;
      requestAnimationFrame(() => {
        const target =
          document.querySelector<HTMLElement>(`[data-comment-row="${focusId}"] button`) ??
          document.querySelector<HTMLElement>(`[data-comment-row="${focusId}"]`) ??
          headingRef.current;
        target?.focus({ preventScroll: true });
      });
    }
  }, []);

  useEffect(() => {
    void loadComments();
  }, [loadComments]);

  function guardDirtyReply(action: () => void, affectedId?: string) {
    if (shouldConfirmReplyDiscard(replyTarget, replyText, affectedId)) {
      setPendingSwitchAction(() => action);
      return;
    }
    action();
  }

  function handleModerate(id: string, action: ModerationAction, nextFocusId: string | null) {
    if (action === "delete") setDeleteTarget(null);
    guardDirtyReply(() => void moderate(id, action, nextFocusId), id);
  }

  async function moderate(id: string, action: ModerationAction, nextFocusId: string | null) {
    setBusy(true);
    try {
      await adminApi.moderateComment(id, action);
      toast(
        t(locale, action === "delete" ? "adminLetterDeleted" : "adminLetterModerated"),
        "success",
      );
      if (replyTarget === id) {
        setReplyTarget(null);
        setReplyText("");
        setReplyError(null);
      }
      pendingFocusCommentIdRef.current = status === statusFilterRef.current ? nextFocusId : null;
      await loadComments();
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        setDeleteTarget(null);
        setLoadState("unauthorized");
      } else {
        toast(t(locale, "errorGeneric"), "error");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleReplySubmit(event: FormEvent<HTMLFormElement>, commentId: string) {
    event.preventDefault();
    const body = replyText.trim();
    if (!body) {
      setReplyError(t(locale, "adminLetterReplyRequired"));
      return;
    }
    setBusy(true);
    setReplyError(null);
    try {
      await adminApi.replyComment(commentId, body);
      setReplyTarget(null);
      setReplyText("");
      toast(t(locale, "adminLetterReplyPublished"), "success");
      await loadComments();
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        setLoadState("unauthorized");
      } else {
        setReplyError(t(locale, "errorGeneric"));
      }
    } finally {
      setBusy(false);
    }
  }

  const notice = commentSessionNotice(loadState === "unauthorized", !!data);
  const counts = data?.counts ?? { pending: 0, approved: 0, spam: 0 };
  const comments = data?.comments ?? [];

  return (
    <section aria-labelledby="admin-letters-heading">
      <div className="page-head desk-heading">
        <h1 ref={headingRef} tabIndex={-1} className="page-title" id="admin-letters-heading">
          {t(locale, "adminLettersTitle")}
        </h1>
      </div>

      {notice === "standalone" ? (
        <SessionExpiredNotice />
      ) : (
        <>
          <FilterTabs<CommentStatusTab>
            groupId="moderation-status"
            ariaLabel={t(locale, "adminLettersFilterLabel")}
            value={status}
            onChange={(next) => {
              if (next === status) return;
              guardDirtyReply(() => {
                statusFilterRef.current = next;
                pendingFocusCommentIdRef.current = null;
                setStatus(next);
                setData(null);
                void loadComments();
                setReplyTarget(null);
                setReplyText("");
                setReplyError(null);
              });
            }}
            options={[
              {
                value: "pending",
                label: tf(locale, "adminStatusCount", {
                  label: t(locale, "adminLettersPending"),
                  count: counts.pending,
                }),
              },
              {
                value: "approved",
                label: tf(locale, "adminStatusCount", {
                  label: t(locale, "adminLettersApproved"),
                  count: counts.approved,
                }),
              },
              {
                value: "spam",
                label: tf(locale, "adminStatusCount", {
                  label: t(locale, "adminLettersSpam"),
                  count: counts.spam,
                }),
              },
            ]}
          />

          {notice === "inline" ? <SessionExpiredNotice newTab /> : null}
          {loadState === "error" ? (
            <div className="form-stack" style={{ paddingBlock: 20 }}>
              <FeedbackNote tone="error">{t(locale, "loadFailed")}</FeedbackNote>
              <div className="od-cluster">
                <Button onClick={() => void loadComments()}>
                  <Icon icon={RefreshCw} size={14} />
                  {t(locale, "retry")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="admin-notes" aria-live="polite">
              {loadState === "loading" && !data ? (
                <p className="empty">{t(locale, "loading")}</p>
              ) : comments.length === 0 ? (
                <p className="empty">{t(locale, "adminLettersEmpty")}</p>
              ) : (
                comments.map((comment, index) => {
                  const contact = [comment.emailMask, comment.websiteMask]
                    .filter(Boolean)
                    .join(" · ");
                  const reply =
                    replyTarget === comment.id ? replyPrompt(locale, comment.status) : null;
                  const nextFocusId = comments[index + 1]?.id ?? comments[index - 1]?.id ?? null;

                  const moreItems: ActionMenuEntry[] = [
                    ...(comment.status === "spam"
                      ? [
                          {
                            id: "approve",
                            label: t(locale, "adminLetterApprove"),
                            icon: Check,
                            disabled: busy,
                            onSelect: () => handleModerate(comment.id, "approve", nextFocusId),
                          },
                        ]
                      : []),
                    ...(comment.status !== "pending"
                      ? [
                          {
                            id: "restore",
                            label: t(locale, "adminLetterMovePending"),
                            icon: Inbox,
                            disabled: busy,
                            onSelect: () => handleModerate(comment.id, "restore", nextFocusId),
                          },
                        ]
                      : []),
                    ...(comment.status !== "spam"
                      ? [
                          {
                            id: "spam",
                            label: t(locale, "adminLetterMarkSpam"),
                            icon: ShieldAlert,
                            disabled: busy,
                            onSelect: () => handleModerate(comment.id, "spam", nextFocusId),
                          },
                        ]
                      : []),
                    { id: "sep-del", type: "separator" },
                    {
                      id: "delete",
                      label: t(locale, "delete"),
                      icon: Trash2,
                      tone: "error",
                      disabled: busy,
                      onSelect: () => setDeleteTarget({ comment, nextFocusId }),
                    },
                  ];

                  return (
                    <article
                      key={comment.id}
                      className="admin-note"
                      data-comment-row={comment.id}
                      tabIndex={-1}
                    >
                      <div
                        className="letter-message"
                        dir="auto"
                        // Sanitized server-side via renderCommentMarkdown.
                        dangerouslySetInnerHTML={{ __html: comment.contentHtml }}
                      />

                      <div className="od-cluster meta" style={{ marginBlockStart: 8 }}>
                        <strong className="admin-note-title">{comment.authorName}</strong>
                        {comment.isAuthor ? (
                          <span className="letter-label" lang="en">
                            {t(locale, "letterAuthorBadge")}
                          </span>
                        ) : null}
                        <SemanticStamp
                          tone={
                            comment.status === "pending"
                              ? "warning"
                              : comment.status === "approved"
                                ? "success"
                                : undefined
                          }
                        >
                          {t(
                            locale,
                            comment.status === "pending"
                              ? "adminLettersPending"
                              : comment.status === "approved"
                                ? "adminLettersApproved"
                                : "adminLettersSpam",
                          )}
                        </SemanticStamp>
                        <time dateTime={comment.createdAt}>{formatIsoDate(comment.createdAt)}</time>
                        {comment.targetKind === "page" && (
                          <SemanticStamp>{t(locale, "pageBadge")}</SemanticStamp>
                        )}
                        {comment.targetTitle ? (
                          <span>
                            ·{" "}
                            {comment.postStatus === "published" ? (
                              <a
                                href={`${comment.targetKind === "page" ? "" : "/posts"}/${encodeURIComponent(comment.targetSlug)}`}
                              >
                                {comment.targetTitle}
                              </a>
                            ) : (
                              comment.targetTitle
                            )}
                            {comment.replyToAuthorName
                              ? ` · ${tf(locale, "letterReplyingTo", { name: comment.replyToAuthorName })}`
                              : ""}
                          </span>
                        ) : null}
                      </div>

                      {!comment.isAuthor ? (
                        <details style={{ marginBlockStart: 6 }}>
                          <summary className="quiet meta">
                            {t(locale, "adminLetterContactDetails")}
                          </summary>
                          <p className="meta" style={{ marginBlockStart: 4 }}>
                            {contact
                              ? `${contact} · ${t(locale, "adminLetterMasked")}`
                              : t(locale, "adminLetterNoEmail")}
                          </p>
                        </details>
                      ) : null}

                      <div className="od-cluster">
                        {comment.status === "pending" ? (
                          <Button
                            variant="primary"
                            disabled={busy}
                            onClick={() => handleModerate(comment.id, "approve", nextFocusId)}
                          >
                            <Icon icon={Check} size={14} />
                            {t(locale, "adminLetterApprove")}
                          </Button>
                        ) : null}
                        {comment.status !== "spam" && !comment.isAuthor ? (
                          <Button
                            disabled={busy}
                            onClick={() => {
                              if (reply) {
                                guardDirtyReply(() => {
                                  setReplyTarget(null);
                                  setReplyText("");
                                  setReplyError(null);
                                });
                              } else {
                                guardDirtyReply(() => {
                                  setReplyTarget(comment.id);
                                  setReplyText("");
                                  setReplyError(null);
                                });
                              }
                            }}
                          >
                            {t(locale, "adminLetterReply")}
                          </Button>
                        ) : null}
                        <ActionMenu
                          label={t(locale, "moreActions")}
                          disabled={busy}
                          items={moreItems}
                        />
                      </div>

                      {reply ? (
                        <form
                          className="admin-inline form-stack"
                          onSubmit={(e) => void handleReplySubmit(e, comment.id)}
                          noValidate
                        >
                          <Field
                            label={tf(locale, "letterReplyingTo", { name: comment.authorName })}
                            htmlFor={`reply-${comment.id}`}
                            hint={reply.notice}
                            error={replyError}
                          >
                            <textarea
                              id={`reply-${comment.id}`}
                              rows={3}
                              maxLength={10000}
                              required
                              disabled={busy}
                              value={replyText}
                              aria-invalid={replyError ? "true" : undefined}
                              aria-describedby={getFieldDescribedBy(`reply-${comment.id}`, {
                                hint: Boolean(reply.notice),
                                error: Boolean(replyError),
                              })}
                              onChange={(e) => {
                                setReplyText(e.currentTarget.value);
                                if (replyError) setReplyError(null);
                              }}
                            />
                          </Field>
                          <div className="od-cluster">
                            <Button type="submit" variant="primary" disabled={busy}>
                              <Icon icon={Send} size={14} />
                              {reply.submit}
                            </Button>
                            <Button
                              disabled={busy}
                              onClick={() => {
                                guardDirtyReply(() => {
                                  setReplyTarget(null);
                                  setReplyText("");
                                  setReplyError(null);
                                });
                              }}
                            >
                              {t(locale, "cancel")}
                            </Button>
                          </div>
                        </form>
                      ) : null}
                    </article>
                  );
                })
              )}
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={pendingSwitchAction !== null}
        onClose={() => setPendingSwitchAction(null)}
        onConfirm={() => {
          const action = pendingSwitchAction;
          setPendingSwitchAction(null);
          action?.();
        }}
        title={t(locale, "discardChanges")}
        message={t(locale, "adminLetterDiscardReplyConfirm")}
        destructive
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            handleModerate(deleteTarget.comment.id, "delete", deleteTarget.nextFocusId);
          }
        }}
        title={t(locale, "adminLetterDeleteTitle")}
        message={t(locale, "adminLetterDeleteConfirm")}
        destructive
        busy={busy}
        returnFocusTo={() => {
          const nextId = deleteTarget?.nextFocusId;
          if (nextId) {
            const el = document.querySelector<HTMLElement>(`[data-comment-row="${nextId}"] button`);
            if (el) return el;
          }
          return headingRef.current;
        }}
      />
    </section>
  );
}

export default function AdminCommentsPageIsland({ page }: { page: PageData }) {
  return (
    <AdminAppProvider page={page} variant="admin">
      <AdminCommentsPage />
    </AdminAppProvider>
  );
}
