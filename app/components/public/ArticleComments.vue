<script setup lang="ts">
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CornerDownRight,
  Info,
  X,
} from "lucide-vue-next";
import type { EngagementMessages } from "#shared/i18n";
import { formatIsoDate, interpolate } from "#shared/i18n/format";
import type { CommentPolicySummary, PublicCommentItem } from "#shared/lib/reader-types";
import type { VisitorBootstrapState } from "~/composables/useVisitorBootstrap";

type FeedbackTone = "info" | "success" | "warning" | "error";

interface TurnstileApi {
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
}

const getTurnstile = (): TurnstileApi | undefined =>
  (window as Window & { turnstile?: TurnstileApi }).turnstile;

let turnstileLoadPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (getTurnstile()) return Promise.resolve();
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

const props = defineProps<{
  messages: EngagementMessages;
  targetId: string;
  targetKind: "post" | "page";
  allowComments: boolean;
  initialComments: readonly PublicCommentItem[];
  policy: CommentPolicySummary;
  visitor: VisitorBootstrapState;
}>();

const emit = defineEmits<{
  approvedComment: [];
}>();

const hydrated = ref(false);
const localApproved = ref<PublicCommentItem[]>([]);
const replyTarget = ref<ReplyTarget | null>(null);

const authorName = ref("");
const authorEmail = ref("");
const authorUrl = ref("");
const contentMd = ref("");
const websiteTrap = ref("");

const fieldErrors = ref<FormFieldErrors>({});
const submitFeedback = ref<SubmitFeedback | null>(null);
const submitting = ref(false);
const retryingToken = ref(false);
const cooldownActive = ref(false);

const turnstileToken = ref<string | null>(null);
const turnstileError = ref(false);
const turnstileAttempt = ref(0);

const turnstileContainerRef = ref<HTMLDivElement | null>(null);
const bodyRef = ref<HTMLTextAreaElement | null>(null);

let turnstileWidgetId: string | null = null;
let submissionId: string | null = null;
let cooldownTimer: number | null = null;
let activeTargetId = props.targetId;

const TONE_ICONS = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
} as const;

function invalidateDraftSubmissionId() {
  submissionId = null;
}

function startRetryCooldown(durationMs = 2100) {
  if (cooldownTimer !== null) window.clearTimeout(cooldownTimer);
  cooldownActive.value = true;
  cooldownTimer = window.setTimeout(() => {
    cooldownTimer = null;
    cooldownActive.value = false;
  }, durationMs);
}

function removeTurnstileWidget() {
  const api = getTurnstile();
  if (turnstileWidgetId && api) {
    try {
      api.remove(turnstileWidgetId);
    } catch {}
    turnstileWidgetId = null;
  }
}

function resetTurnstile() {
  turnstileToken.value = null;
  const api = getTurnstile();
  if (turnstileWidgetId && api) {
    try {
      api.reset(turnstileWidgetId);
    } catch {}
  }
}

let turnstileCleanup: (() => void) | undefined;

watch(
  [
    () => props.allowComments,
    () => props.visitor.turnstileSiteKey.value,
    turnstileAttempt,
    turnstileContainerRef,
  ],
  ([allow, siteKey, _attempt, container]) => {
    turnstileCleanup?.();
    turnstileCleanup = undefined;

    if (!import.meta.client || !allow || !siteKey || !container) return;

    let cancelled = false;
    turnstileError.value = false;

    void loadTurnstileScript()
      .then(() => {
        const api = getTurnstile();
        if (cancelled || !turnstileContainerRef.value || !api) return;
        removeTurnstileWidget();
        turnstileWidgetId = api.render(turnstileContainerRef.value, {
          sitekey: siteKey,
          theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
          callback: (token) => {
            if (!cancelled) {
              turnstileToken.value = token;
              turnstileError.value = false;
            }
          },
          "expired-callback": () => {
            if (!cancelled) turnstileToken.value = null;
          },
          "error-callback": () => {
            if (!cancelled) {
              turnstileToken.value = null;
              turnstileError.value = true;
            }
          },
        });
      })
      .catch(() => {
        if (!cancelled) turnstileError.value = true;
      });

    turnstileCleanup = () => {
      cancelled = true;
      removeTurnstileWidget();
    };
  },
);

onMounted(() => {
  hydrated.value = true;
  activeTargetId = props.targetId;
});

watch(
  () => props.targetId,
  (nextId) => {
    activeTargetId = nextId;
    localApproved.value = [];
    replyTarget.value = null;
    fieldErrors.value = {};
    submitFeedback.value = null;
    submissionId = null;
  },
);

onBeforeUnmount(() => {
  turnstileCleanup?.();
  if (cooldownTimer !== null) window.clearTimeout(cooldownTimer);
});

const threads = computed(() => {
  const byId = new Map<string, PublicCommentItem>();
  for (const item of props.initialComments) byId.set(item.id, item);
  for (const item of localApproved.value) byId.set(item.id, item);
  return buildThreads([...byId.values()], props.visitor.myPending.value);
});

const submitDisabled = computed(
  () =>
    !hydrated.value ||
    submitting.value ||
    retryingToken.value ||
    cooldownActive.value ||
    Boolean(props.visitor.turnstileSiteKey.value && !turnstileToken.value),
);

function handleSelectReply(comment: PublicCommentItem, rootId: string) {
  replyTarget.value = {
    rootId,
    replyToId: comment.id,
    authorName: comment.authorName,
  };
  invalidateDraftSubmissionId();
  requestAnimationFrame(() => {
    bodyRef.value?.focus();
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    bodyRef.value?.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "center",
    });
  });
}

function validateForm(): FormFieldErrors {
  const errors: FormFieldErrors = {};
  const name = authorName.value.trim();
  const email = authorEmail.value.trim();
  const url = authorUrl.value.trim();
  const body = contentMd.value.trim();

  if (!name) errors.authorName = props.messages.letterNameRequired;
  if (props.policy.requireEmail && !email) {
    errors.authorEmail = props.messages.letterEmailRequired;
  } else if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.authorEmail = props.messages.letterEmailInvalid;
  }
  if (url && !isSafeHttpUrl(url)) {
    errors.authorUrl = props.messages.letterWebsiteInvalid;
  }
  if (!body) errors.contentMd = props.messages.letterBodyRequired;
  return errors;
}

async function handleSubmit() {
  if (!hydrated.value || submitting.value || cooldownActive.value) return;

  const errors = validateForm();
  fieldErrors.value = errors;
  submitFeedback.value = null;
  if (Object.keys(errors).length > 0) return;

  const requestedTargetId = props.targetId;
  submitting.value = true;
  try {
    const bootstrapped = props.visitor.ready.value ? null : await props.visitor.waitForBootstrap();
    const activeToken = props.visitor.formToken.value ?? bootstrapped?.formToken ?? null;
    const activeSiteKey =
      props.visitor.turnstileSiteKey.value ?? bootstrapped?.turnstileSiteKey ?? null;

    if (activeSiteKey && !turnstileToken.value) {
      submitFeedback.value = { tone: "error", message: props.messages.letterTurnstileError };
      return;
    }

    if (!submissionId) {
      submissionId = generateClientSubmissionId();
    }

    const payload: Record<string, unknown> = {
      authorName: authorName.value.trim(),
      contentMd: contentMd.value.trim(),
      clientSubmissionId: submissionId,
    };
    if (authorEmail.value.trim()) payload.authorEmail = authorEmail.value.trim();
    if (authorUrl.value.trim()) payload.authorUrl = authorUrl.value.trim();
    if (replyTarget.value) {
      payload.rootId = replyTarget.value.rootId;
      payload.replyToId = replyTarget.value.replyToId;
    }
    if (websiteTrap.value) payload.websiteTrap = websiteTrap.value;
    if (activeToken) payload.renderToken = activeToken;
    if (turnstileToken.value) payload.turnstileToken = turnstileToken.value;

    const res = await fetch(
      `/api/${props.targetKind}s/${encodeURIComponent(requestedTargetId)}/comments`,
      {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
      },
    );

    if (activeTargetId !== requestedTargetId) return;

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
        props.visitor.appendPendingComment(createdComment);
      } else {
        if (!localApproved.value.some((c) => c.id === createdComment.id)) {
          localApproved.value = [...localApproved.value, createdComment];
        }
        emit("approvedComment");
      }
      contentMd.value = "";
      replyTarget.value = null;
      fieldErrors.value = {};
      submitFeedback.value = {
        tone: "success",
        message: data.pending ? props.messages.letterSentForReview : props.messages.letterPublished,
      };
      submissionId = null;
      resetTurnstile();
      return;
    }

    const code = data?.error ?? "";
    if (code === "invalid_form_token") {
      const refreshed = await props.visitor.refresh();
      if (activeTargetId !== requestedTargetId) return;
      if (typeof refreshed?.formToken === "string" && refreshed.formToken.trim().length > 0) {
        startRetryCooldown(2100);
        submitFeedback.value = { tone: "info", message: props.messages.letterTokenRefreshed };
      } else {
        submitFeedback.value = {
          tone: "error",
          message: props.messages.visitorStatusLoadFailed,
          canRetryToken: true,
        };
      }
    } else if (code === "submitted_too_fast") {
      startRetryCooldown(2100);
      submitFeedback.value = {
        tone: "warning",
        message: interpolate(props.messages.letterRateLimitedWait, { seconds: 3 }),
      };
    } else if (code === "rate_limited") {
      const seconds = parseRetrySeconds(res, data);
      submitFeedback.value = {
        tone: "warning",
        message: seconds
          ? interpolate(props.messages.letterRateLimitedWait, { seconds })
          : props.messages.letterRateLimited,
      };
    } else if (code === "comments_closed") {
      submitFeedback.value = { tone: "warning", message: props.messages.lettersClosed };
    } else if (code === "turnstile_failed") {
      resetTurnstile();
      submitFeedback.value = { tone: "error", message: props.messages.letterTurnstileError };
    } else {
      if (code !== "validation_error" && code !== "spam_detected" && code !== "ip_blocked") {
        resetTurnstile();
      }
      submitFeedback.value = {
        tone: "error",
        message: data?.message || props.messages.errorGeneric,
      };
    }
  } catch {
    if (activeTargetId === requestedTargetId) {
      submitFeedback.value = { tone: "error", message: props.messages.errorGeneric };
    }
  } finally {
    if (activeTargetId === requestedTargetId) {
      submitting.value = false;
    }
  }
}

async function handleRetryVisitorToken() {
  if (retryingToken.value || submitting.value) return;
  const requestedTargetId = props.targetId;
  retryingToken.value = true;
  try {
    const refreshed = await props.visitor.refresh();
    if (activeTargetId !== requestedTargetId) return;
    if (typeof refreshed?.formToken === "string" && refreshed.formToken.trim().length > 0) {
      startRetryCooldown(2100);
      submitFeedback.value = { tone: "info", message: props.messages.letterTokenRefreshed };
    } else {
      submitFeedback.value = {
        tone: "error",
        message: props.messages.visitorStatusLoadFailed,
        canRetryToken: true,
      };
    }
  } finally {
    if (activeTargetId === requestedTargetId) {
      retryingToken.value = false;
    }
  }
}
</script>

<template>
  <section
    id="letters"
    class="mt-9 font-sans text-[15px] leading-[1.65] [scroll-margin-top:calc(var(--header-height)+16px)] md:mt-12 md:text-[16px]"
    aria-labelledby="letters-heading"
  >
    <h2
      id="letters-heading"
      class="mb-5 font-serif font-reading-semibold text-[26px] leading-[1.4] [overflow-wrap:anywhere]"
    >
      {{ messages.lettersTitle }}
    </h2>

    <div v-if="threads.length > 0" class="grid gap-5 sm:gap-6">
      <div v-for="{ root, replies } in threads" :key="root.id" class="min-w-0">
        <article
          :id="`letter-${root.id}`"
          class="min-w-0 [scroll-margin-top:calc(var(--header-height)+16px)]"
        >
          <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <span class="font-ui-semibold [overflow-wrap:anywhere]">
              <a
                v-if="isSafeHttpUrl(root.authorUrl)"
                :href="root.authorUrl"
                target="_blank"
                rel="noopener noreferrer nofollow ugc"
              >
                {{ root.authorName }}
              </a>
              <template v-else>{{ root.authorName }}</template>
            </span>
            <span v-if="root.isAuthor" class="text-[11px] tracking-[0.08em] text-metadata">
              {{ messages.letterAuthorBadge }}
            </span>
            <span
              v-if="root.replyToAuthorName"
              class="inline-flex items-center gap-1 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
            >
              <CornerDownRight
                :size="13"
                :stroke-width="1.65"
                class="size-[13px] shrink-0"
                aria-hidden="true"
              />
              {{ root.replyToAuthorName }}
            </span>
            <time
              class="font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
              :datetime="root.createdAt"
            >
              {{ formatIsoDate(root.createdAt) }}
            </time>
            <span
              v-if="root.status === 'pending'"
              class="inline-flex w-fit max-w-full items-center gap-[5px] border border-feedback-line bg-feedback-bg px-1.5 py-[1px] font-sans font-ui-semibold text-[12px] leading-[1.55] text-feedback-text [overflow-wrap:anywhere]"
              data-tone="info"
            >
              <Info :size="14" :stroke-width="1.65" class="size-3.5 shrink-0" aria-hidden="true" />
              {{ messages.letterPendingSelf }}
            </span>
          </div>

          <div
            class="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] [&>p+p]:mt-2 [&_img]:h-auto [&_img]:max-w-full [&_pre]:max-w-full [&_pre]:overflow-x-auto"
            v-html="root.contentHtml"
          />

          <div v-if="allowComments && root.status === 'approved'" class="mt-1.5">
            <button
              type="button"
              class="inline-flex min-h-10 items-center justify-center gap-1.5 border-0 bg-transparent p-0 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary transition-colors duration-160 ease-ink hover:text-ink hover:underline md:min-h-[34px]"
              :disabled="submitting"
              @click="handleSelectReply(root, root.id)"
            >
              {{ messages.letterReply }}
            </button>
          </div>
        </article>

        <div
          v-if="replies.length > 0"
          class="mt-[18px] grid gap-[18px] border-l border-hairline pl-3 sm:mt-6 sm:gap-6 sm:pl-[15px]"
        >
          <article
            v-for="reply in replies"
            :id="`letter-${reply.id}`"
            :key="reply.id"
            class="min-w-0 [scroll-margin-top:calc(var(--header-height)+16px)]"
          >
            <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
              <span class="font-ui-semibold [overflow-wrap:anywhere]">
                <a
                  v-if="isSafeHttpUrl(reply.authorUrl)"
                  :href="reply.authorUrl"
                  target="_blank"
                  rel="noopener noreferrer nofollow ugc"
                >
                  {{ reply.authorName }}
                </a>
                <template v-else>{{ reply.authorName }}</template>
              </span>
              <span v-if="reply.isAuthor" class="text-[11px] tracking-[0.08em] text-metadata">
                {{ messages.letterAuthorBadge }}
              </span>
              <span
                v-if="reply.replyToAuthorName"
                class="inline-flex items-center gap-1 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
              >
                <CornerDownRight
                  :size="13"
                  :stroke-width="1.65"
                  class="size-[13px] shrink-0"
                  aria-hidden="true"
                />
                {{ reply.replyToAuthorName }}
              </span>
              <time
                class="font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
                :datetime="reply.createdAt"
              >
                {{ formatIsoDate(reply.createdAt) }}
              </time>
              <span
                v-if="reply.status === 'pending'"
                class="inline-flex w-fit max-w-full items-center gap-[5px] border border-feedback-line bg-feedback-bg px-1.5 py-[1px] font-sans font-ui-semibold text-[12px] leading-[1.55] text-feedback-text [overflow-wrap:anywhere]"
                data-tone="info"
              >
                <Info
                  :size="14"
                  :stroke-width="1.65"
                  class="size-3.5 shrink-0"
                  aria-hidden="true"
                />
                {{ messages.letterPendingSelf }}
              </span>
            </div>

            <div
              class="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] [&>p+p]:mt-2 [&_img]:h-auto [&_img]:max-w-full [&_pre]:max-w-full [&_pre]:overflow-x-auto"
              v-html="reply.contentHtml"
            />

            <div v-if="allowComments && reply.status === 'approved'" class="mt-1.5">
              <button
                type="button"
                class="inline-flex min-h-10 items-center justify-center gap-1.5 border-0 bg-transparent p-0 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary transition-colors duration-160 ease-ink hover:text-ink hover:underline md:min-h-[34px]"
                :disabled="submitting"
                @click="handleSelectReply(reply, root.id)"
              >
                {{ messages.letterReply }}
              </button>
            </div>
          </article>
        </div>
      </div>
    </div>
    <p v-else class="py-5 text-metadata">{{ messages.lettersEmpty }}</p>

    <p
      v-if="!allowComments"
      class="mt-5 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
    >
      {{ messages.lettersClosed }}
    </p>
    <form
      v-else
      class="mt-6 grid content-start gap-4"
      method="post"
      novalidate
      @submit.prevent="handleSubmit"
    >
      <div
        v-if="replyTarget"
        class="flex flex-wrap items-center justify-between gap-2 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums sm:justify-start"
      >
        <span>
          {{ interpolate(messages.letterReplyingTo, { name: replyTarget.authorName }) }}
        </span>
        <button
          type="button"
          class="inline-flex min-h-10 items-center justify-center gap-1.5 border-0 bg-transparent p-0 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary transition-colors duration-160 ease-ink hover:text-ink hover:underline md:min-h-[34px]"
          :disabled="submitting"
          @click="
            replyTarget = null;
            invalidateDraftSubmissionId();
          "
        >
          <X :size="14" :stroke-width="1.65" class="size-3.5 shrink-0" aria-hidden="true" />
          {{ messages.letterCancelReply }}
        </button>
      </div>

      <fieldset class="m-0 grid min-w-0 content-start gap-4 border-0 p-0" :disabled="submitting">
        <div class="sr-only" aria-hidden="true">
          <label for="letter-website-trap">Website</label>
          <input
            id="letter-website-trap"
            v-model="websiteTrap"
            name="websiteTrap"
            type="text"
            tabindex="-1"
            autocomplete="off"
          >
        </div>

        <div class="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
          <div class="grid min-w-0 content-start gap-2">
            <label
              for="letter-name"
              class="inline-flex items-center font-ui-medium text-[14px] text-secondary"
            >
              {{ messages.letterName }}
            </label>
            <input
              id="letter-name"
              v-model="authorName"
              class="min-h-[42px] w-full min-w-0 max-w-full rounded-[2px] border border-hairline bg-paper px-2.5 py-2 text-ink transition-[background-color,border-color,color] duration-180 ease-out focus:border-secondary aria-[invalid=true]:border-danger-accent"
              name="authorName"
              type="text"
              maxlength="100"
              autocomplete="name"
              required
              :aria-invalid="fieldErrors.authorName ? 'true' : undefined"
              :aria-describedby="fieldErrors.authorName ? 'letter-name-error' : undefined"
              @input="
                invalidateDraftSubmissionId();
                if (fieldErrors.authorName) fieldErrors.authorName = undefined;
              "
            >
            <p
              v-if="fieldErrors.authorName"
              id="letter-name-error"
              data-tone="error"
              class="flex items-start gap-1.5 border border-feedback-line bg-feedback-bg px-3 py-2 text-[14px] text-feedback-text [overflow-wrap:anywhere]"
              role="alert"
            >
              <AlertCircle
                :size="15"
                :stroke-width="1.65"
                class="mt-[0.2em] size-[15px] shrink-0"
                aria-hidden="true"
              />
              <span>{{ fieldErrors.authorName }}</span>
            </p>
          </div>

          <div class="grid min-w-0 content-start gap-2">
            <label
              for="letter-email"
              class="inline-flex items-center font-ui-medium text-[14px] text-secondary"
            >
              {{ messages.letterEmail }}
            </label>
            <input
              id="letter-email"
              v-model="authorEmail"
              class="min-h-[42px] w-full min-w-0 max-w-full rounded-[2px] border border-hairline bg-paper px-2.5 py-2 text-ink transition-[background-color,border-color,color] duration-180 ease-out focus:border-secondary aria-[invalid=true]:border-danger-accent"
              name="authorEmail"
              type="email"
              autocomplete="email"
              :required="policy.requireEmail"
              :aria-invalid="fieldErrors.authorEmail ? 'true' : undefined"
              :aria-describedby="fieldErrors.authorEmail ? 'letter-email-error' : undefined"
              @input="
                invalidateDraftSubmissionId();
                if (fieldErrors.authorEmail) fieldErrors.authorEmail = undefined;
              "
            >
            <p
              v-if="fieldErrors.authorEmail"
              id="letter-email-error"
              data-tone="error"
              class="flex items-start gap-1.5 border border-feedback-line bg-feedback-bg px-3 py-2 text-[14px] text-feedback-text [overflow-wrap:anywhere]"
              role="alert"
            >
              <AlertCircle
                :size="15"
                :stroke-width="1.65"
                class="mt-[0.2em] size-[15px] shrink-0"
                aria-hidden="true"
              />
              <span>{{ fieldErrors.authorEmail }}</span>
            </p>
          </div>

          <div class="grid min-w-0 content-start gap-2 sm:col-span-full">
            <label
              for="letter-website"
              class="inline-flex items-center font-ui-medium text-[14px] text-secondary"
            >
              {{ messages.letterWebsite }}
            </label>
            <input
              id="letter-website"
              v-model="authorUrl"
              class="min-h-[42px] w-full min-w-0 max-w-full rounded-[2px] border border-hairline bg-paper px-2.5 py-2 text-ink transition-[background-color,border-color,color] duration-180 ease-out focus:border-secondary aria-[invalid=true]:border-danger-accent"
              name="authorUrl"
              type="url"
              placeholder="https://"
              autocomplete="url"
              :aria-invalid="fieldErrors.authorUrl ? 'true' : undefined"
              :aria-describedby="fieldErrors.authorUrl ? 'letter-website-error' : undefined"
              @input="
                invalidateDraftSubmissionId();
                if (fieldErrors.authorUrl) fieldErrors.authorUrl = undefined;
              "
            >
            <p
              v-if="fieldErrors.authorUrl"
              id="letter-website-error"
              data-tone="error"
              class="flex items-start gap-1.5 border border-feedback-line bg-feedback-bg px-3 py-2 text-[14px] text-feedback-text [overflow-wrap:anywhere]"
              role="alert"
            >
              <AlertCircle
                :size="15"
                :stroke-width="1.65"
                class="mt-[0.2em] size-[15px] shrink-0"
                aria-hidden="true"
              />
              <span>{{ fieldErrors.authorUrl }}</span>
            </p>
          </div>
        </div>

        <div class="grid min-w-0 content-start gap-2">
          <label
            for="letter-body"
            class="inline-flex items-center font-ui-medium text-[14px] text-secondary"
          >
            {{ messages.letterBody }}
          </label>
          <textarea
            id="letter-body"
            ref="bodyRef"
            v-model="contentMd"
            class="min-h-[88px] w-full min-w-0 max-w-full resize-y rounded-[2px] border border-hairline bg-paper px-2.5 py-2 text-ink transition-[background-color,border-color,color] duration-180 ease-out focus:border-secondary aria-[invalid=true]:border-danger-accent"
            name="contentMd"
            rows="4"
            maxlength="10000"
            required
            :aria-invalid="fieldErrors.contentMd ? 'true' : undefined"
            :aria-describedby="fieldErrors.contentMd ? 'letter-body-error' : undefined"
            @input="
              invalidateDraftSubmissionId();
              if (fieldErrors.contentMd) fieldErrors.contentMd = undefined;
            "
          />
          <p
            v-if="fieldErrors.contentMd"
            id="letter-body-error"
            data-tone="error"
            class="flex items-start gap-1.5 border border-feedback-line bg-feedback-bg px-3 py-2 text-[14px] text-feedback-text [overflow-wrap:anywhere]"
            role="alert"
          >
            <AlertCircle
              :size="15"
              :stroke-width="1.65"
              class="mt-[0.2em] size-[15px] shrink-0"
              aria-hidden="true"
            />
            <span>{{ fieldErrors.contentMd }}</span>
          </p>
        </div>

        <div v-if="visitor.turnstileSiteKey.value" class="grid content-start gap-4">
          <div class="flex max-w-full flex-wrap items-center gap-2 overflow-x-auto">
            <div ref="turnstileContainerRef" />
            <button
              v-if="turnstileError"
              type="button"
              class="inline-flex min-h-11 items-center justify-center gap-[7px] rounded-[2px] border border-hairline bg-paper px-3 py-1.5 font-sans font-ui-medium text-[14px] leading-[1.55] tracking-[0.02em] text-ink transition-[transform,color,background-color,border-color] duration-160 ease-ink hover:bg-inset active:scale-[0.985] md:min-h-9"
              @click="turnstileAttempt++"
            >
              {{ messages.retry }}
            </button>
          </div>
          <p
            v-if="turnstileError"
            data-tone="error"
            class="flex items-start gap-1.5 border border-feedback-line bg-feedback-bg px-3 py-2 text-[14px] text-feedback-text [overflow-wrap:anywhere]"
            role="alert"
          >
            <AlertCircle
              :size="15"
              :stroke-width="1.65"
              class="mt-[0.2em] size-[15px] shrink-0"
              aria-hidden="true"
            />
            <span>{{ messages.letterTurnstileError }}</span>
          </p>
        </div>

        <div v-if="submitFeedback" class="grid content-start gap-4">
          <p
            class="flex items-start gap-1.5 border border-feedback-line bg-feedback-bg px-3 py-2 text-[14px] text-feedback-text [overflow-wrap:anywhere]"
            :data-tone="submitFeedback.tone"
            role="alert"
          >
            <component
              :is="TONE_ICONS[submitFeedback.tone]"
              :size="15"
              :stroke-width="1.65"
              class="mt-[0.2em] size-[15px] shrink-0"
              aria-hidden="true"
            />
            <span>{{ submitFeedback.message }}</span>
          </p>
          <div v-if="submitFeedback.canRetryToken">
            <button
              type="button"
              class="inline-flex min-h-11 items-center justify-center gap-[7px] rounded-[2px] border border-hairline bg-paper px-3 py-1.5 font-sans font-ui-medium text-[14px] leading-[1.55] tracking-[0.02em] text-ink transition-[transform,color,background-color,border-color] duration-160 ease-ink hover:enabled:bg-inset active:enabled:scale-[0.985] disabled:border-hairline disabled:bg-inset disabled:text-metadata md:min-h-9"
              :disabled="retryingToken || submitting"
              @click="handleRetryVisitorToken"
            >
              {{ retryingToken ? messages.loading : messages.visitorReloadStatus }}
            </button>
          </div>
        </div>

        <div>
          <button
            type="submit"
            class="inline-flex min-h-11 w-full items-center justify-center gap-[7px] rounded-[2px] border border-ink bg-ink px-[18px] py-1.5 font-sans font-ui-semibold text-[14px] leading-[1.55] tracking-[0.02em] text-paper transition-[transform,color,background-color,border-color] duration-160 ease-ink hover:enabled:border-secondary hover:enabled:bg-secondary active:enabled:scale-[0.985] disabled:border-hairline disabled:bg-inset disabled:text-metadata sm:min-h-10 sm:w-auto"
            :disabled="submitDisabled"
          >
            {{ submitting ? messages.letterSending : messages.letterSend }}
          </button>
        </div>
      </fieldset>
    </form>
  </section>
</template>
