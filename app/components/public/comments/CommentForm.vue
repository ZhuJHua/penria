<script setup lang="ts">
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-vue-next";
import { storeToRefs } from "pinia";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { CommentPolicySummary, PublicCommentItem } from "#shared/contracts";
import { type EngagementMessages, t } from "#shared/i18n";
import { interpolate } from "#shared/i18n/format";
import type { VisitorBootstrapState } from "~/composables/useVisitorBootstrap";
import { useSiteStore } from "~/stores/site";
import {
  type FormFieldErrors,
  generateClientSubmissionId,
  parseRetrySeconds,
  type ReplyTarget,
  type SubmitFeedback,
  validateCommentForm,
} from "./helpers";
import { useCommentTurnstile } from "./useCommentTurnstile";

const TONE_ICONS = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
} as const;

const props = defineProps<{
  messages: EngagementMessages;
  targetId: string;
  targetKind: "post" | "page";
  allowComments: boolean;
  policy: CommentPolicySummary;
  visitor: VisitorBootstrapState;
  replyTarget: ReplyTarget | null;
}>();

const submitting = defineModel<boolean>("submitting", { default: false });

const emit = defineEmits<{
  cancelReply: [];
  submitted: [payload: { comment: PublicCommentItem; pending: boolean }];
}>();

const hydrated = ref(false);
const authorName = ref("");
const authorEmail = ref("");
const authorUrl = ref("");
const contentMd = ref("");
const websiteTrap = ref("");

const fieldErrors = ref<FormFieldErrors>({});
const submitFeedback = ref<SubmitFeedback | null>(null);
const retryingToken = ref(false);
const cooldownActive = ref(false);

const { locale } = storeToRefs(useSiteStore());

const emailLabel = computed(() => t(locale.value, "setupFieldEmail"));
const emailHint = computed(() =>
  t(locale.value, props.policy.requireEmail ? "emailRequiredHint" : "emailOptionalHint"),
);
const turnstileExpiredMessage = computed(() => t(locale.value, "turnstileExpired"));

const nameRef = ref<HTMLInputElement | null>(null);
const emailRef = ref<HTMLInputElement | null>(null);
const websiteRef = ref<HTMLInputElement | null>(null);
const bodyRef = ref<HTMLTextAreaElement | null>(null);

let submissionId: string | null = null;
let cooldownTimer: number | null = null;
let activeTargetId = props.targetId;

const {
  containerRef: turnstileContainerRef,
  token: turnstileToken,
  error: turnstileError,
  expired: turnstileExpired,
  retry: retryTurnstile,
  reset: resetTurnstile,
} = useCommentTurnstile({
  allowComments: () => props.allowComments,
  siteKey: () => props.visitor.turnstileSiteKey.value,
});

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

onMounted(() => {
  hydrated.value = true;
  activeTargetId = props.targetId;
});

watch(
  () => props.targetId,
  (nextId) => {
    activeTargetId = nextId;
    fieldErrors.value = {};
    submitFeedback.value = null;
    submissionId = null;
  },
);

onBeforeUnmount(() => {
  if (cooldownTimer !== null) window.clearTimeout(cooldownTimer);
});

const submitDisabled = computed(
  () =>
    !hydrated.value ||
    submitting.value ||
    retryingToken.value ||
    cooldownActive.value ||
    Boolean(props.visitor.turnstileSiteKey.value && !turnstileToken.value),
);

function focusForReply() {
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

function handleCancelReply() {
  emit("cancelReply");
  invalidateDraftSubmissionId();
  bodyRef.value?.focus({ preventScroll: true });
}

async function handleSubmit() {
  if (!hydrated.value || submitting.value || cooldownActive.value) return;

  const errors = validateCommentForm(
    {
      authorName: authorName.value,
      authorEmail: authorEmail.value,
      authorUrl: authorUrl.value,
      contentMd: contentMd.value,
    },
    props.policy,
    props.messages,
  );
  fieldErrors.value = errors;
  submitFeedback.value = null;
  if (Object.keys(errors).length > 0) {
    const firstInvalid = errors.authorName
      ? nameRef.value
      : errors.authorEmail
        ? emailRef.value
        : errors.authorUrl
          ? websiteRef.value
          : bodyRef.value;
    if (firstInvalid) {
      firstInvalid.focus({ preventScroll: true });
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      firstInvalid.scrollIntoView({
        block: "center",
        behavior: reduceMotion ? "auto" : "smooth",
      });
    }
    return;
  }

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
    if (props.replyTarget) {
      payload.rootId = props.replyTarget.rootId;
      payload.replyToId = props.replyTarget.replyToId;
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
      emit("submitted", { comment: data.comment, pending: Boolean(data.pending) });
      contentMd.value = "";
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

defineExpose({
  focusForReply,
});
</script>

<template>
  <form
    class="mt-6 grid content-start gap-4"
    method="post"
    novalidate
    @submit.prevent="handleSubmit"
  >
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
            {{ props.messages.letterName }}
          </label>
          <input
            id="letter-name"
            ref="nameRef"
            v-model="authorName"
            class="min-h-[42px] w-full min-w-0 max-w-full rounded-[2px] border border-(--control-edge) bg-paper px-2.5 py-2 text-ink transition-[background-color,border-color,color] duration-180 ease-out focus:border-secondary aria-[invalid=true]:border-danger-accent"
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
            {{ emailLabel }}
          </label>
          <input
            id="letter-email"
            ref="emailRef"
            v-model="authorEmail"
            class="min-h-[42px] w-full min-w-0 max-w-full rounded-[2px] border border-(--control-edge) bg-paper px-2.5 py-2 text-ink transition-[background-color,border-color,color] duration-180 ease-out focus:border-secondary aria-[invalid=true]:border-danger-accent"
            name="authorEmail"
            type="email"
            autocomplete="email"
            :required="props.policy.requireEmail"
            :aria-invalid="fieldErrors.authorEmail ? 'true' : undefined"
            :aria-describedby="
              fieldErrors.authorEmail ? 'letter-email-hint letter-email-error' : 'letter-email-hint'
            "
            @input="
              invalidateDraftSubmissionId();
              if (fieldErrors.authorEmail) fieldErrors.authorEmail = undefined;
            "
          >
          <p id="letter-email-hint" class="text-[12px] leading-[1.5] text-metadata">
            {{ emailHint }}
          </p>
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
            {{ props.messages.letterWebsite }}
          </label>
          <input
            id="letter-website"
            ref="websiteRef"
            v-model="authorUrl"
            class="min-h-[42px] w-full min-w-0 max-w-full rounded-[2px] border border-(--control-edge) bg-paper px-2.5 py-2 text-ink transition-[background-color,border-color,color] duration-180 ease-out focus:border-secondary aria-[invalid=true]:border-danger-accent"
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
        <div
          v-if="props.replyTarget"
          class="flex flex-wrap items-center justify-between gap-2 border-l-2 border-(--control-edge) pl-2.5 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums sm:justify-start"
        >
          <span class="min-w-0 [overflow-wrap:anywhere]">
            {{
              interpolate(props.messages.letterReplyingTo, { name: props.replyTarget.authorName })
            }}
          </span>
          <button
            type="button"
            class="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 border-0 bg-transparent p-0 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary transition-colors duration-160 ease-ink hover:text-ink hover:underline md:min-h-[34px] [@media(pointer:coarse)]:min-h-11"
            :disabled="submitting"
            @click="handleCancelReply"
          >
            <X :size="14" :stroke-width="1.65" class="size-3.5 shrink-0" aria-hidden="true" />
            {{ props.messages.letterCancelReply }}
          </button>
        </div>
        <label
          for="letter-body"
          class="inline-flex items-center font-ui-medium text-[14px] text-secondary"
        >
          {{ props.messages.letterBody }}
        </label>
        <textarea
          id="letter-body"
          ref="bodyRef"
          v-model="contentMd"
          class="min-h-[88px] w-full min-w-0 max-w-full resize-y rounded-[2px] border border-(--control-edge) bg-paper px-2.5 py-2 text-ink transition-[background-color,border-color,color] duration-180 ease-out focus:border-secondary aria-[invalid=true]:border-danger-accent"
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

      <div v-if="props.visitor.turnstileSiteKey.value" class="grid content-start gap-4">
        <div class="flex max-w-full flex-wrap items-center gap-2 overflow-x-auto">
          <div ref="turnstileContainerRef" />
          <button
            v-if="turnstileError || turnstileExpired"
            type="button"
            class="inline-flex min-h-11 items-center justify-center gap-[7px] rounded-[2px] border border-hairline bg-paper px-3 py-1.5 font-sans font-ui-medium text-[14px] leading-[1.55] tracking-[0.02em] text-ink transition-[transform,color,background-color,border-color] duration-160 ease-ink hover:bg-inset active:scale-[0.985] md:min-h-9 [@media(pointer:coarse)]:min-h-11"
            @click="retryTurnstile"
          >
            {{ props.messages.retry }}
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
          <span>{{ props.messages.letterTurnstileError }}</span>
        </p>
        <p
          v-else-if="turnstileExpired"
          data-tone="warning"
          class="flex items-start gap-1.5 border border-feedback-line bg-feedback-bg px-3 py-2 text-[14px] text-feedback-text [overflow-wrap:anywhere]"
          role="status"
        >
          <AlertTriangle
            :size="15"
            :stroke-width="1.65"
            class="mt-[0.2em] size-[15px] shrink-0"
            aria-hidden="true"
          />
          <span>{{ turnstileExpiredMessage }}</span>
        </p>
      </div>

      <div v-if="submitFeedback" class="grid content-start gap-4">
        <p
          class="flex items-start gap-1.5 border border-feedback-line bg-feedback-bg px-3 py-2 text-[14px] text-feedback-text [overflow-wrap:anywhere]"
          :data-tone="submitFeedback.tone"
          :role="
            submitFeedback.tone === 'error' || submitFeedback.tone === 'warning'
              ? 'alert'
              : 'status'
          "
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
            {{ retryingToken ? props.messages.loading : props.messages.visitorReloadStatus }}
          </button>
        </div>
      </div>

      <div>
        <button
          type="submit"
          class="inline-flex min-h-11 w-full items-center justify-center gap-[7px] rounded-[2px] border border-ink bg-ink px-[18px] py-1.5 font-sans font-ui-semibold text-[14px] leading-[1.55] tracking-[0.02em] text-paper transition-[transform,color,background-color,border-color] duration-160 ease-ink hover:enabled:border-secondary hover:enabled:bg-secondary active:enabled:scale-[0.985] disabled:border-hairline disabled:bg-inset disabled:text-metadata sm:min-h-10 sm:w-auto"
          :disabled="submitDisabled"
        >
          {{ submitting ? props.messages.letterSending : props.messages.letterSend }}
        </button>
      </div>
    </fieldset>
  </form>
</template>
