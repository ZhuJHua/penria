<script setup lang="ts">
import { X } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { CommentPolicySummary, PublicCommentItem } from "#shared/contracts";
import { type EngagementMessages, t } from "#shared/i18n";
import { interpolate } from "#shared/i18n/format";
import Button from "~/components/ui/Button.vue";
import FeedbackNote from "~/components/ui/FeedbackNote.vue";
import Field from "~/components/ui/Field.vue";
import type { ControlHandle } from "~/components/ui/field-utils";
import Input from "~/components/ui/Input.vue";
import Textarea from "~/components/ui/Textarea.vue";
import type { VisitorBootstrapState } from "~/composables/useVisitorBootstrap";
import { useSiteStore } from "~/stores/site";
import { prefersReducedMotion } from "~/utils/format";
import {
  type FormFieldErrors,
  generateClientSubmissionId,
  parseRetrySeconds,
  type ReplyTarget,
  type SubmitFeedback,
  validateCommentForm,
} from "./helpers";
import { useCommentTurnstile } from "./useCommentTurnstile";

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

const nameRef = ref<ControlHandle<HTMLInputElement> | null>(null);
const emailRef = ref<ControlHandle<HTMLInputElement> | null>(null);
const websiteRef = ref<ControlHandle<HTMLInputElement> | null>(null);
const bodyRef = ref<ControlHandle<HTMLTextAreaElement> | null>(null);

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
    bodyRef.value?.element?.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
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
      firstInvalid.element?.scrollIntoView({
        block: "center",
        behavior: prefersReducedMotion() ? "auto" : "smooth",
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
          aria-hidden="true"
          data-honeypot=""
          autocomplete="off"
        >
      </div>

      <div class="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
        <Field
          html-for="letter-name"
          :label="props.messages.letterName"
          required
          :error="fieldErrors.authorName"
        >
          <Input
            ref="nameRef"
            v-model="authorName"
            name="authorName"
            type="text"
            maxlength="100"
            autocomplete="name"
            @input="
              invalidateDraftSubmissionId();
              if (fieldErrors.authorName) fieldErrors.authorName = undefined;
            "
          />
        </Field>

        <Field
          html-for="letter-email"
          :label="emailLabel"
          :hint="emailHint"
          :required="props.policy.requireEmail"
          :error="fieldErrors.authorEmail"
        >
          <Input
            ref="emailRef"
            v-model="authorEmail"
            name="authorEmail"
            type="email"
            autocomplete="email"
            @input="
              invalidateDraftSubmissionId();
              if (fieldErrors.authorEmail) fieldErrors.authorEmail = undefined;
            "
          />
        </Field>

        <Field
          html-for="letter-website"
          :label="props.messages.letterWebsite"
          :error="fieldErrors.authorUrl"
          class="sm:col-span-full"
        >
          <Input
            ref="websiteRef"
            v-model="authorUrl"
            name="authorUrl"
            type="url"
            placeholder="https://"
            autocomplete="url"
            @input="
              invalidateDraftSubmissionId();
              if (fieldErrors.authorUrl) fieldErrors.authorUrl = undefined;
            "
          />
        </Field>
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
          <Button
            variant="quiet"
            class="min-h-10 shrink-0 md:min-h-[34px] [@media(pointer:coarse)]:min-h-11"
            :disabled="submitting"
            @click="handleCancelReply"
          >
            <X :size="14" class="size-3.5 shrink-0" aria-hidden="true" />
            {{ props.messages.letterCancelReply }}
          </Button>
        </div>
        <Field
          html-for="letter-body"
          :label="props.messages.letterBody"
          required
          :error="fieldErrors.contentMd"
        >
          <Textarea
            ref="bodyRef"
            v-model="contentMd"
            name="contentMd"
            :rows="4"
            maxlength="10000"
            @input="
              invalidateDraftSubmissionId();
              if (fieldErrors.contentMd) fieldErrors.contentMd = undefined;
            "
          />
        </Field>
      </div>

      <div v-if="props.visitor.turnstileSiteKey.value" class="grid content-start gap-4">
        <div class="flex max-w-full flex-wrap items-center gap-2 overflow-x-auto">
          <div ref="turnstileContainerRef" />
          <Button
            v-if="turnstileError || turnstileExpired"
            class="[@media(pointer:coarse)]:min-h-11"
            @click="retryTurnstile"
          >
            {{ props.messages.retry }}
          </Button>
        </div>
        <FeedbackNote v-if="turnstileError" tone="error" role="alert">
          {{ props.messages.letterTurnstileError }}
        </FeedbackNote>
        <FeedbackNote v-else-if="turnstileExpired" tone="warning" role="status">
          {{ turnstileExpiredMessage }}
        </FeedbackNote>
      </div>

      <div v-if="submitFeedback" class="grid content-start gap-4">
        <FeedbackNote
          :tone="submitFeedback.tone"
          :role="
            submitFeedback.tone === 'error' || submitFeedback.tone === 'warning'
              ? 'alert'
              : 'status'
          "
        >
          {{ submitFeedback.message }}
        </FeedbackNote>
        <div v-if="submitFeedback.canRetryToken">
          <Button :disabled="retryingToken || submitting" @click="handleRetryVisitorToken">
            {{ retryingToken ? props.messages.loading : props.messages.visitorReloadStatus }}
          </Button>
        </div>
      </div>

      <div>
        <Button
          type="submit"
          variant="primary"
          :busy="submitting"
          :disabled="submitDisabled"
          class="w-full px-[18px] sm:min-h-10 sm:w-auto"
        >
          {{ submitting ? props.messages.letterSending : props.messages.letterSend }}
        </Button>
      </div>
    </fieldset>
  </form>
</template>
