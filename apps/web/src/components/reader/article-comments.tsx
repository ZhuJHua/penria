import { CornerDownRight, X } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FeedbackNote, SemanticStamp } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldError, getFieldDescribedBy } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import type { EngagementMessages } from "@/i18n";
import { formatIsoDate, interpolate } from "@/i18n/format";
import type { FeedbackTone } from "@/lib/preferences";
import type { CommentPolicySummary, PublicCommentItem } from "./types";
import type { VisitorBootstrapState } from "./use-visitor-bootstrap";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          theme?: "light" | "dark" | "auto";
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        },
      ) => string;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

let turnstileLoadPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (window.turnstile) return Promise.resolve();
  if (turnstileLoadPromise) return turnstileLoadPromise;

  turnstileLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]',
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => {
          existing.remove();
          turnstileLoadPromise = null;
          reject(new Error("Turnstile script failed"));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      turnstileLoadPromise = null;
      reject(new Error("Turnstile script failed"));
    };
    document.head.appendChild(script);
  });

  return turnstileLoadPromise;
}

function generateClientSubmissionId(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function isSafeHttpUrl(url: string | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function parseRetrySeconds(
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

interface CommentThread {
  root: PublicCommentItem;
  replies: PublicCommentItem[];
}

function buildThreads(
  approved: readonly PublicCommentItem[],
  pending: readonly PublicCommentItem[],
): CommentThread[] {
  const byId = new Map<string, PublicCommentItem>();
  for (const item of approved) byId.set(item.id, item);
  for (const item of pending) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }

  const all = [...byId.values()].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  const threadMap = new Map<string, CommentThread>();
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

interface ReplyTarget {
  rootId: string;
  replyToId: string;
  authorName: string;
}

interface FormFieldErrors {
  authorName?: string;
  authorEmail?: string;
  authorUrl?: string;
  contentMd?: string;
}

interface SubmitFeedback {
  tone: FeedbackTone;
  message: string;
  canRetryToken?: boolean;
}

export interface ArticleCommentsProps {
  messages: EngagementMessages;
  targetId: string;
  targetKind: "post" | "page";
  allowComments: boolean;
  initialComments: readonly PublicCommentItem[];
  policy: CommentPolicySummary;
  visitor: VisitorBootstrapState;
  onApprovedComment?: () => void;
}

export function ArticleComments({
  messages,
  targetId,
  targetKind,
  allowComments,
  initialComments,
  policy,
  visitor,
  onApprovedComment,
}: ArticleCommentsProps) {
  const [hydrated, setHydrated] = useState(false);
  const [localApproved, setLocalApproved] = useState<PublicCommentItem[]>([]);
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);

  const [authorName, setAuthorName] = useState("");
  const [authorEmail, setAuthorEmail] = useState("");
  const [authorUrl, setAuthorUrl] = useState("");
  const [contentMd, setContentMd] = useState("");
  const [websiteTrap, setWebsiteTrap] = useState("");

  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});
  const [submitFeedback, setSubmitFeedback] = useState<SubmitFeedback | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [retryingToken, setRetryingToken] = useState(false);
  const [cooldownActive, setCooldownActive] = useState(false);

  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileError, setTurnstileError] = useState(false);
  const [turnstileAttempt, setTurnstileAttempt] = useState(0);

  const turnstileContainerRef = useRef<HTMLDivElement>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const submissionIdRef = useRef<string | null>(null);
  const cooldownTimerRef = useRef<number | null>(null);
  const activeTargetIdRef = useRef(targetId);

  useEffect(() => {
    setHydrated(true);
    activeTargetIdRef.current = targetId;
    return () => {
      if (cooldownTimerRef.current) window.clearTimeout(cooldownTimerRef.current);
    };
  }, [targetId]);

  const startRetryCooldown = useCallback((durationMs = 2100) => {
    if (cooldownTimerRef.current) window.clearTimeout(cooldownTimerRef.current);
    setCooldownActive(true);
    cooldownTimerRef.current = window.setTimeout(() => {
      cooldownTimerRef.current = null;
      setCooldownActive(false);
    }, durationMs);
  }, []);

  const resetTurnstile = useCallback(() => {
    setTurnstileToken(null);
    if (turnstileWidgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(turnstileWidgetIdRef.current);
      } catch {}
    }
  }, []);

  useEffect(() => {
    const siteKey = visitor.turnstileSiteKey;
    if (!allowComments || !siteKey || !turnstileContainerRef.current) return;

    let cancelled = false;
    setTurnstileError(false);

    void loadTurnstileScript()
      .then(() => {
        if (cancelled || !turnstileContainerRef.current || !window.turnstile) return;
        if (turnstileWidgetIdRef.current) {
          try {
            window.turnstile.remove(turnstileWidgetIdRef.current);
          } catch {}
          turnstileWidgetIdRef.current = null;
        }
        turnstileWidgetIdRef.current = window.turnstile.render(turnstileContainerRef.current, {
          sitekey: siteKey,
          theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
          callback: (token) => {
            if (!cancelled) {
              setTurnstileToken(token);
              setTurnstileError(false);
            }
          },
          "expired-callback": () => {
            if (!cancelled) setTurnstileToken(null);
          },
          "error-callback": () => {
            if (!cancelled) {
              setTurnstileToken(null);
              setTurnstileError(true);
            }
          },
        });
      })
      .catch(() => {
        if (!cancelled) setTurnstileError(true);
      });

    return () => {
      cancelled = true;
      if (turnstileWidgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {}
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [allowComments, visitor.turnstileSiteKey, turnstileAttempt]);

  const approvedCombined = useMemo(() => {
    const byId = new Map<string, PublicCommentItem>();
    for (const item of initialComments) byId.set(item.id, item);
    for (const item of localApproved) byId.set(item.id, item);
    return [...byId.values()];
  }, [initialComments, localApproved]);

  const threads = useMemo(
    () => buildThreads(approvedCombined, visitor.myPending),
    [approvedCombined, visitor.myPending],
  );

  function invalidateDraftSubmissionId() {
    submissionIdRef.current = null;
  }

  function handleSelectReply(comment: PublicCommentItem, rootId: string) {
    setReplyTarget({
      rootId,
      replyToId: comment.id,
      authorName: comment.authorName,
    });
    invalidateDraftSubmissionId();
    requestAnimationFrame(() => {
      bodyRef.current?.focus();
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      bodyRef.current?.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "center",
      });
    });
  }

  function validateForm(): FormFieldErrors {
    const errors: FormFieldErrors = {};
    const name = authorName.trim();
    const email = authorEmail.trim();
    const url = authorUrl.trim();
    const body = contentMd.trim();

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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated || submitting || cooldownActive) return;

    const errors = validateForm();
    setFieldErrors(errors);
    setSubmitFeedback(null);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const bootstrapped = visitor.ready ? null : await visitor.waitForBootstrap();
      const activeToken = visitor.formToken ?? bootstrapped?.formToken ?? null;
      const activeSiteKey = visitor.turnstileSiteKey ?? bootstrapped?.turnstileSiteKey ?? null;

      if (activeSiteKey && !turnstileToken) {
        setSubmitFeedback({ tone: "error", message: messages.letterTurnstileError });
        return;
      }

      if (!submissionIdRef.current) {
        submissionIdRef.current = generateClientSubmissionId();
      }

      const payload: Record<string, unknown> = {
        authorName: authorName.trim(),
        contentMd: contentMd.trim(),
        clientSubmissionId: submissionIdRef.current,
      };
      if (authorEmail.trim()) payload.authorEmail = authorEmail.trim();
      if (authorUrl.trim()) payload.authorUrl = authorUrl.trim();
      if (replyTarget) {
        payload.rootId = replyTarget.rootId;
        payload.replyToId = replyTarget.replyToId;
      }
      if (websiteTrap) payload.websiteTrap = websiteTrap;
      if (activeToken) payload.renderToken = activeToken;
      if (turnstileToken) payload.turnstileToken = turnstileToken;

      const res = await fetch(`/api/${targetKind}s/${encodeURIComponent(targetId)}/comments`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (activeTargetIdRef.current !== targetId) return;

      const data = (await res.json().catch(() => null)) as {
        comment?: PublicCommentItem;
        pending?: boolean;
        error?: string;
        message?: string;
        retryAfter?: unknown;
        details?: unknown;
      } | null;

      if (res.ok && data?.comment) {
        const createdComment = data.comment;
        if (data.pending) {
          visitor.appendPendingComment(createdComment);
        } else {
          setLocalApproved((prev) =>
            prev.some((c) => c.id === createdComment.id) ? prev : [...prev, createdComment],
          );
          onApprovedComment?.();
        }
        setContentMd("");
        setReplyTarget(null);
        setFieldErrors({});
        setSubmitFeedback({
          tone: "success",
          message: data.pending ? messages.letterSentForReview : messages.letterPublished,
        });
        submissionIdRef.current = null;
        resetTurnstile();
        return;
      }

      const code = data?.error ?? "";
      if (code === "invalid_form_token") {
        // Refresh the expired/invalid token while keeping draft text, reply target, and clientSubmissionId intact.
        const refreshed = await visitor.refresh();
        if (activeTargetIdRef.current !== targetId) return;
        if (typeof refreshed?.formToken === "string" && refreshed.formToken.trim().length > 0) {
          startRetryCooldown(2100);
          setSubmitFeedback({ tone: "info", message: messages.letterTokenRefreshed });
        } else {
          setSubmitFeedback({
            tone: "error",
            message: messages.visitorStatusLoadFailed,
            canRetryToken: true,
          });
        }
      } else if (code === "submitted_too_fast") {
        startRetryCooldown(2100);
        setSubmitFeedback({
          tone: "warning",
          message: interpolate(messages.letterRateLimitedWait, { seconds: 3 }),
        });
      } else if (code === "rate_limited") {
        const seconds = parseRetrySeconds(res, data);
        setSubmitFeedback({
          tone: "warning",
          message: seconds
            ? interpolate(messages.letterRateLimitedWait, { seconds })
            : messages.letterRateLimited,
        });
      } else if (code === "comments_closed") {
        setSubmitFeedback({ tone: "warning", message: messages.lettersClosed });
      } else if (code === "turnstile_failed") {
        resetTurnstile();
        setSubmitFeedback({ tone: "error", message: messages.letterTurnstileError });
      } else {
        // Reset Turnstile because downstream errors can occur after the single-use token is consumed.
        if (code !== "validation_error" && code !== "spam_detected" && code !== "ip_blocked") {
          resetTurnstile();
        }
        setSubmitFeedback({
          tone: "error",
          message: data?.message || messages.errorGeneric,
        });
      }
    } catch {
      if (activeTargetIdRef.current === targetId) {
        setSubmitFeedback({ tone: "error", message: messages.errorGeneric });
      }
    } finally {
      if (activeTargetIdRef.current === targetId) {
        setSubmitting(false);
      }
    }
  }

  async function handleRetryVisitorToken() {
    if (retryingToken || submitting) return;
    setRetryingToken(true);
    try {
      const refreshed = await visitor.refresh();
      if (activeTargetIdRef.current !== targetId) return;
      if (typeof refreshed?.formToken === "string" && refreshed.formToken.trim().length > 0) {
        startRetryCooldown(2100);
        setSubmitFeedback({ tone: "info", message: messages.letterTokenRefreshed });
      } else {
        setSubmitFeedback({
          tone: "error",
          message: messages.visitorStatusLoadFailed,
          canRetryToken: true,
        });
      }
    } finally {
      if (activeTargetIdRef.current === targetId) {
        setRetryingToken(false);
      }
    }
  }

  function renderLetter(comment: PublicCommentItem, rootId: string) {
    const dateText = formatIsoDate(comment.createdAt);
    const safeAuthorUrl = isSafeHttpUrl(comment.authorUrl) ? comment.authorUrl : null;

    return (
      <article key={comment.id} id={`letter-${comment.id}`}>
        <div className="od-cluster" style={{ ["--od-gap" as string]: "6px 10px" }}>
          <span className="letter-author">
            {safeAuthorUrl ? (
              <a href={safeAuthorUrl} target="_blank" rel="noopener noreferrer nofollow ugc">
                {comment.authorName}
              </a>
            ) : (
              comment.authorName
            )}
          </span>
          {comment.isAuthor ? (
            <span className="letter-label">{messages.letterAuthorBadge}</span>
          ) : null}
          {comment.replyToAuthorName ? (
            <span className="meta">
              <Icon icon={CornerDownRight} size={13} /> {comment.replyToAuthorName}
            </span>
          ) : null}
          <time className="meta" dateTime={comment.createdAt}>
            {dateText}
          </time>
          {comment.status === "pending" ? (
            <SemanticStamp tone="info">{messages.letterPendingSelf}</SemanticStamp>
          ) : null}
        </div>

        <div className="letter-message" dangerouslySetInnerHTML={{ __html: comment.contentHtml }} />

        {allowComments && comment.status === "approved" ? (
          <div style={{ marginBlockStart: "6px" }}>
            <button
              type="button"
              className="quiet"
              disabled={submitting}
              onClick={() => handleSelectReply(comment, rootId)}
            >
              {messages.letterReply}
            </button>
          </div>
        ) : null}
      </article>
    );
  }

  const submitDisabled =
    !hydrated ||
    submitting ||
    retryingToken ||
    cooldownActive ||
    Boolean(visitor.turnstileSiteKey && !turnstileToken);

  return (
    <section className="letters" id="letters" aria-labelledby="letters-heading">
      <h2 id="letters-heading" className="section-title">
        {messages.lettersTitle}
      </h2>

      {threads.length > 0 ? (
        <div className="letter-list">
          {threads.map(({ root, replies }) => (
            <div key={root.id}>
              {renderLetter(root, root.id)}
              {replies.length > 0 ? (
                <div className="letter-replies">
                  {replies.map((reply) => renderLetter(reply, root.id))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <p className="empty">{messages.lettersEmpty}</p>
      )}

      {!allowComments ? (
        <p className="meta" style={{ marginBlockStart: "20px" }}>
          {messages.lettersClosed}
        </p>
      ) : (
        <form
          className="letter-form form-stack"
          method="post"
          noValidate
          onSubmit={(event) => void handleSubmit(event)}
        >
          {replyTarget ? (
            <div className="reply-context meta">
              <span>
                {interpolate(messages.letterReplyingTo, { name: replyTarget.authorName })}
              </span>
              <button
                type="button"
                className="quiet"
                disabled={submitting}
                onClick={() => {
                  setReplyTarget(null);
                  invalidateDraftSubmissionId();
                }}
              >
                <Icon icon={X} size={14} />
                {messages.letterCancelReply}
              </button>
            </div>
          ) : null}

          <fieldset className="od-fieldset form-stack" disabled={submitting}>
            <div className="sr-only" aria-hidden="true">
              <label htmlFor="letter-website-trap">Website</label>
              <input
                id="letter-website-trap"
                name="websiteTrap"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={websiteTrap}
                onChange={(e) => setWebsiteTrap(e.target.value)}
              />
            </div>

            <div className="form-grid">
              <Field
                label={messages.letterName}
                htmlFor="letter-name"
                error={fieldErrors.authorName}
              >
                <input
                  id="letter-name"
                  name="authorName"
                  type="text"
                  maxLength={100}
                  autoComplete="name"
                  required
                  aria-invalid={fieldErrors.authorName ? "true" : undefined}
                  aria-describedby={getFieldDescribedBy("letter-name", {
                    error: Boolean(fieldErrors.authorName),
                  })}
                  value={authorName}
                  onChange={(e) => {
                    setAuthorName(e.target.value);
                    invalidateDraftSubmissionId();
                    if (fieldErrors.authorName) {
                      setFieldErrors((prev) => ({ ...prev, authorName: undefined }));
                    }
                  }}
                />
              </Field>

              <Field
                label={messages.letterEmail}
                htmlFor="letter-email"
                error={fieldErrors.authorEmail}
              >
                <input
                  id="letter-email"
                  name="authorEmail"
                  type="email"
                  autoComplete="email"
                  required={policy.requireEmail}
                  aria-invalid={fieldErrors.authorEmail ? "true" : undefined}
                  aria-describedby={getFieldDescribedBy("letter-email", {
                    error: Boolean(fieldErrors.authorEmail),
                  })}
                  value={authorEmail}
                  onChange={(e) => {
                    setAuthorEmail(e.target.value);
                    invalidateDraftSubmissionId();
                    if (fieldErrors.authorEmail) {
                      setFieldErrors((prev) => ({ ...prev, authorEmail: undefined }));
                    }
                  }}
                />
              </Field>

              <Field
                label={messages.letterWebsite}
                htmlFor="letter-website"
                error={fieldErrors.authorUrl}
                className="span-all"
              >
                <input
                  id="letter-website"
                  name="authorUrl"
                  type="url"
                  placeholder="https://"
                  autoComplete="url"
                  aria-invalid={fieldErrors.authorUrl ? "true" : undefined}
                  aria-describedby={getFieldDescribedBy("letter-website", {
                    error: Boolean(fieldErrors.authorUrl),
                  })}
                  value={authorUrl}
                  onChange={(e) => {
                    setAuthorUrl(e.target.value);
                    invalidateDraftSubmissionId();
                    if (fieldErrors.authorUrl) {
                      setFieldErrors((prev) => ({ ...prev, authorUrl: undefined }));
                    }
                  }}
                />
              </Field>
            </div>

            <Field label={messages.letterBody} htmlFor="letter-body" error={fieldErrors.contentMd}>
              <textarea
                ref={bodyRef}
                id="letter-body"
                name="contentMd"
                rows={4}
                maxLength={10000}
                required
                aria-invalid={fieldErrors.contentMd ? "true" : undefined}
                aria-describedby={getFieldDescribedBy("letter-body", {
                  error: Boolean(fieldErrors.contentMd),
                })}
                value={contentMd}
                onChange={(e) => {
                  setContentMd(e.target.value);
                  invalidateDraftSubmissionId();
                  if (fieldErrors.contentMd) {
                    setFieldErrors((prev) => ({ ...prev, contentMd: undefined }));
                  }
                }}
              />
            </Field>

            {visitor.turnstileSiteKey ? (
              <div className="form-stack">
                <div className="od-cluster">
                  <div ref={turnstileContainerRef} />
                  {turnstileError ? (
                    <Button onClick={() => setTurnstileAttempt((n) => n + 1)}>
                      {messages.retry}
                    </Button>
                  ) : null}
                </div>
                {turnstileError ? <FieldError>{messages.letterTurnstileError}</FieldError> : null}
              </div>
            ) : null}

            {submitFeedback ? (
              <div className="form-stack">
                <FeedbackNote tone={submitFeedback.tone} role="alert">
                  {submitFeedback.message}
                </FeedbackNote>
                {submitFeedback.canRetryToken ? (
                  <div>
                    <Button
                      disabled={retryingToken || submitting}
                      onClick={() => void handleRetryVisitorToken()}
                    >
                      {retryingToken ? messages.loading : messages.visitorReloadStatus}
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div>
              <Button variant="primary" type="submit" disabled={submitDisabled}>
                {submitting ? messages.letterSending : messages.letterSend}
              </Button>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
