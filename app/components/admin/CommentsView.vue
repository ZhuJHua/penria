<script setup lang="ts">
import { Check, ChevronRight, Inbox, RefreshCw, Send, ShieldAlert, Trash2 } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import type { AdminCommentDTO, AdminCommentsListResponse } from "#shared/contracts";
import { formatIsoDate, t, tf } from "#shared/i18n/admin";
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
} from "~/components/ui";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import {
  type CommentStatusTab,
  commentSessionNotice,
  fetchCommentPage,
  type ModerationAction,
  replyPrompt,
  shouldConfirmReplyDiscard,
} from "./comments-helpers";
import SessionNotice from "./SessionNotice.vue";

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();

const status = ref<CommentStatusTab>("pending");
const statusFilterRef = { current: "pending" as CommentStatusTab };
const data = ref<AdminCommentsListResponse | null>(null);
const loadState = ref<"loading" | "ready" | "error" | "unauthorized">("loading");
const busy = ref(false);

const replyTarget = ref<string | null>(null);
const replyText = ref("");
const replyError = ref<string | null>(null);
const pendingSwitchAction = ref<(() => void) | null>(null);
const deleteTarget = ref<{
  comment: AdminCommentDTO;
  nextFocusId: string | null;
} | null>(null);
const deleteReturnFocus = ref<HTMLElement | null>(null);

const headingRef = ref<HTMLHeadingElement | null>(null);
let mounted = true;
let reqSeq = 0;

onBeforeRouteLeave(
  () =>
    !replyTarget.value ||
    !replyText.value.trim() ||
    window.confirm(t(locale.value, "editorUnsavedLeave")),
);

function resolveCommentFocusTarget(focusId: string | null): HTMLElement | null {
  if (focusId) {
    const target =
      document.querySelector<HTMLElement>(
        `[data-comment-row="${focusId}"] button:not(:disabled)`,
      ) ?? document.querySelector<HTMLElement>(`[data-comment-row="${focusId}"]`);
    if (target) return target;
  }
  return headingRef.value;
}

async function loadComments() {
  const seq = ++reqSeq;
  loadState.value = "loading";
  const page = await fetchCommentPage(statusFilterRef);
  if (!page || !mounted || seq !== reqSeq) return;
  loadState.value = page.state;
  if (page.state !== "ready") return;
  data.value = page.data;
}

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!replyTarget.value || !replyText.value.trim()) return;
  event.preventDefault();
  event.returnValue = "";
}

onMounted(() => {
  mounted = true;
  window.addEventListener("beforeunload", onBeforeUnload);
  void loadComments();
});

onUnmounted(() => {
  mounted = false;
  window.removeEventListener("beforeunload", onBeforeUnload);
});

function guardDirtyReply(action: () => void, affectedId?: string) {
  if (shouldConfirmReplyDiscard(replyTarget.value, replyText.value, affectedId)) {
    pendingSwitchAction.value = action;
    return;
  }
  action();
}

function closeDeleteDialog() {
  if (busy.value) return;
  deleteReturnFocus.value = null;
  deleteTarget.value = null;
}

function handleModerate(id: string, action: ModerationAction, nextFocusId: string | null) {
  if (action === "delete") {
    deleteReturnFocus.value = resolveCommentFocusTarget(nextFocusId);
    deleteTarget.value = null;
  }
  guardDirtyReply(() => void moderate(id, action, nextFocusId), id);
}

async function moderate(id: string, action: ModerationAction, nextFocusId: string | null) {
  busy.value = true;
  let shouldRestoreFocus = false;
  let focusId: string | null = null;
  try {
    await adminApi.moderateComment(id, action);
    toast(
      t(locale.value, action === "delete" ? "adminLetterDeleted" : "adminLetterModerated"),
      "success",
    );
    if (replyTarget.value === id) {
      replyTarget.value = null;
      replyText.value = "";
      replyError.value = null;
    }
    focusId = status.value === statusFilterRef.current ? nextFocusId : null;
    await loadComments();
    shouldRestoreFocus = true;
  } catch (error) {
    if (error instanceof AdminApiError && error.status === 401) {
      deleteReturnFocus.value = null;
      deleteTarget.value = null;
      loadState.value = "unauthorized";
    } else {
      toast(t(locale.value, "errorGeneric"), "error");
    }
  } finally {
    busy.value = false;
  }
  if (shouldRestoreFocus && mounted && loadState.value === "ready") {
    await nextTick();
    resolveCommentFocusTarget(focusId)?.focus({ preventScroll: true });
  }
}

async function handleReplySubmit(commentId: string) {
  const body = replyText.value.trim();
  if (!body) {
    replyError.value = t(locale.value, "adminLetterReplyRequired");
    return;
  }
  busy.value = true;
  replyError.value = null;
  try {
    await adminApi.replyComment(commentId, body);
    replyTarget.value = null;
    replyText.value = "";
    toast(t(locale.value, "adminLetterReplyPublished"), "success");
    await loadComments();
  } catch (error) {
    if (error instanceof AdminApiError && error.status === 401) {
      loadState.value = "unauthorized";
    } else {
      replyError.value = t(locale.value, "errorGeneric");
    }
  } finally {
    busy.value = false;
  }
}

function switchTab(next: CommentStatusTab) {
  if (next === status.value) return;
  guardDirtyReply(() => {
    statusFilterRef.current = next;
    status.value = next;
    data.value = null;
    void loadComments();
    replyTarget.value = null;
    replyText.value = "";
    replyError.value = null;
  });
}

function toggleReply(comment: AdminCommentDTO) {
  if (replyTarget.value === comment.id) {
    guardDirtyReply(() => {
      replyTarget.value = null;
      replyText.value = "";
      replyError.value = null;
    });
  } else {
    guardDirtyReply(() => {
      replyTarget.value = comment.id;
      replyText.value = "";
      replyError.value = null;
    });
  }
}

function buildMoreItems(comment: AdminCommentDTO, index: number): ActionMenuEntry[] {
  const nextFocusId = comments.value[index + 1]?.id ?? comments.value[index - 1]?.id ?? null;
  return [
    ...(comment.status === "spam"
      ? [
          {
            id: "approve",
            label: t(locale.value, "adminLetterApprove"),
            icon: Check,
            disabled: busy.value,
            onSelect: () => handleModerate(comment.id, "approve", nextFocusId),
          },
        ]
      : []),
    ...(comment.status !== "pending"
      ? [
          {
            id: "restore",
            label: t(locale.value, "adminLetterMovePending"),
            icon: Inbox,
            disabled: busy.value,
            onSelect: () => handleModerate(comment.id, "restore", nextFocusId),
          },
        ]
      : []),
    ...(comment.status !== "spam"
      ? [
          {
            id: "spam",
            label: t(locale.value, "adminLetterMarkSpam"),
            icon: ShieldAlert,
            disabled: busy.value,
            onSelect: () => handleModerate(comment.id, "spam", nextFocusId),
          },
        ]
      : []),
    { id: "sep-del", type: "separator" },
    {
      id: "delete",
      label: t(locale.value, "delete"),
      icon: Trash2,
      tone: "error",
      disabled: busy.value,
      onSelect: () => {
        deleteReturnFocus.value = null;
        deleteTarget.value = { comment, nextFocusId };
      },
    },
  ];
}

function contactInfo(comment: AdminCommentDTO) {
  const contact = [comment.emailMask, comment.websiteMask].filter(Boolean).join(" · ");
  return contact
    ? `${contact} · ${t(locale.value, "adminLetterMasked")}`
    : t(locale.value, "adminLetterNoEmail");
}

function nextFocusIdFor(index: number) {
  return comments.value[index + 1]?.id ?? comments.value[index - 1]?.id ?? null;
}

const notice = computed(() =>
  commentSessionNotice(loadState.value === "unauthorized", Boolean(data.value)),
);
const counts = computed(() => data.value?.counts ?? { pending: 0, approved: 0, spam: 0 });
const comments = computed(() => data.value?.comments ?? []);

const tabOptions = computed(() => [
  {
    value: "pending" as const,
    label: tf(locale.value, "adminStatusCount", {
      label: t(locale.value, "adminLettersPending"),
      count: counts.value.pending,
    }),
  },
  {
    value: "approved" as const,
    label: tf(locale.value, "adminStatusCount", {
      label: t(locale.value, "adminLettersApproved"),
      count: counts.value.approved,
    }),
  },
  {
    value: "spam" as const,
    label: tf(locale.value, "adminStatusCount", {
      label: t(locale.value, "adminLettersSpam"),
      count: counts.value.spam,
    }),
  },
]);
</script>

<template>
  <section aria-labelledby="admin-letters-heading">
    <div class="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-3 mb-6">
      <h1
        id="admin-letters-heading"
        ref="headingRef"
        tabindex="-1"
        class="font-serif font-reading-semibold text-[clamp(26px,5vw+7px,36px)] leading-[1.3] md:leading-[1.25] tracking-normal [html[lang='en']_&]:tracking-[-0.02em] wrap-anywhere text-ink"
      >
        {{ t(locale, "adminLettersTitle") }}
      </h1>
    </div>

    <SessionNotice v-if="notice === 'standalone'" />

    <template v-else>
      <FilterTabs
        group-id="moderation-status"
        :label="t(locale, 'adminLettersFilterLabel')"
        :model-value="status"
        :options="tabOptions"
        @update:model-value="switchTab"
      />

      <div v-if="notice === 'inline'" class="mt-3">
        <SessionNotice new-tab />
      </div>

      <div v-if="loadState === 'error'" class="grid gap-4 content-start py-5">
        <FeedbackNote tone="error">{{ t(locale, "loadFailed") }}</FeedbackNote>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="loadComments">
            <Icon :icon="RefreshCw" :size="14" />
            {{ t(locale, "retry") }}
          </Button>
        </div>
      </div>

      <div v-else class="grid gap-0" aria-live="polite">
        <p v-if="loadState === 'loading' && !data" class="text-metadata py-5">
          {{ t(locale, "loading") }}
        </p>
        <p v-else-if="comments.length === 0" class="text-metadata py-5">
          {{ t(locale, "adminLettersEmpty") }}
        </p>
        <article
          v-for="(comment, index) in comments"
          v-else
          :key="comment.id"
          class="py-4 border-b border-hairline wrap-anywhere transition-colors duration-180 ease-out"
          :data-comment-row="comment.id"
          tabindex="-1"
        >
          <!-- Sanitized server-side via renderCommentMarkdown. -->
          <!-- eslint-disable-next-line vue/no-v-html -->
          <div
            class="mt-1 whitespace-pre-wrap wrap-anywhere [&_p+p]:mt-2"
            dir="auto"
            v-html="comment.contentHtml"
          />

          <div
            class="flex flex-wrap items-center gap-2 min-w-0 mt-2 text-[13px]/[1.65] font-sans text-metadata tabular-nums"
          >
            <strong class="font-ui-semibold text-ink">{{ comment.authorName }}</strong>
            <span v-if="comment.isAuthor" class="tracking-[0.08em] text-[11px] text-metadata">
              {{ t(locale, "letterAuthorBadge") }}
            </span>
            <SemanticStamp
              :tone="
                comment.status === 'pending'
                  ? 'warning'
                  : comment.status === 'approved'
                    ? 'success'
                    : undefined
              "
            >
              {{
                t(
                  locale,
                  comment.status === "pending"
                    ? "adminLettersPending"
                    : comment.status === "approved"
                      ? "adminLettersApproved"
                      : "adminLettersSpam",
                )
              }}
            </SemanticStamp>
            <time :datetime="comment.createdAt">{{ formatIsoDate(comment.createdAt) }}</time>
            <SemanticStamp v-if="comment.targetKind === 'page'">
              {{ t(locale, "pageBadge") }}
            </SemanticStamp>
            <span v-if="comment.targetTitle">
              ·
              <a
                v-if="comment.postStatus === 'published'"
                class="hover:text-ink hover:underline"
                :href="`${comment.targetKind === 'page' ? '' : '/posts'}/${encodeURIComponent(comment.targetSlug)}`"
              >
                {{ comment.targetTitle }}
              </a>
              <template v-else>{{ comment.targetTitle }}</template>
              {{
                comment.replyToAuthorName
                  ? ` · ${tf(locale, "letterReplyingTo", { name: comment.replyToAuthorName })}`
                  : ""
              }}
            </span>
          </div>

          <details v-if="!comment.isAuthor" class="group/contact mt-1.5">
            <summary
              class="inline-flex items-center gap-1.5 min-h-[30px] cursor-pointer list-none [&::-webkit-details-marker]:hidden text-[13px]/[1.65] font-sans font-ui-medium text-metadata hover:text-ink transition-colors duration-160 ease-ink"
            >
              <Icon
                :icon="ChevronRight"
                :size="14"
                class="transition-transform duration-160 ease-ink group-open/contact:rotate-90"
              />
              <span>{{ t(locale, "adminLetterContactDetails") }}</span>
            </summary>
            <p class="mt-1 text-[13px]/[1.65] font-sans text-metadata tabular-nums">
              {{ contactInfo(comment) }}
            </p>
          </details>

          <div class="flex flex-wrap items-center gap-2 min-w-0 mt-2">
            <Button
              v-if="comment.status === 'pending'"
              variant="primary"
              :disabled="busy"
              @click="handleModerate(comment.id, 'approve', nextFocusIdFor(index))"
            >
              <Icon :icon="Check" :size="14" />
              {{ t(locale, "adminLetterApprove") }}
            </Button>
            <Button
              v-if="comment.status !== 'spam' && !comment.isAuthor"
              :disabled="busy"
              @click="toggleReply(comment)"
            >
              {{ t(locale, "adminLetterReply") }}
            </Button>
            <ActionMenu
              :label="t(locale, 'moreActions')"
              align="start"
              :disabled="busy"
              :items="buildMoreItems(comment, index)"
            />
          </div>

          <form
            v-if="replyTarget === comment.id"
            class="mt-2.5 max-w-[520px] grid gap-4 content-start"
            novalidate
            @submit.prevent="handleReplySubmit(comment.id)"
          >
            <Field
              :label="tf(locale, 'letterReplyingTo', { name: comment.authorName })"
              :html-for="`reply-${comment.id}`"
              :hint="replyPrompt(locale, comment.status).notice"
              :error="replyError"
            >
              <textarea
                :id="`reply-${comment.id}`"
                v-model="replyText"
                rows="3"
                maxlength="10000"
                required
                :disabled="busy"
                :aria-invalid="replyError ? 'true' : undefined"
                :aria-describedby="
                  getFieldDescribedBy(`reply-${comment.id}`, {
                    hint: Boolean(replyPrompt(locale, comment.status).notice),
                    error: Boolean(replyError),
                  })
                "
                @input="replyError && (replyError = null)"
              />
            </Field>
            <div class="flex flex-wrap items-center gap-2 min-w-0">
              <Button type="submit" variant="primary" :disabled="busy">
                <Icon :icon="Send" :size="14" />
                {{ replyPrompt(locale, comment.status).submit }}
              </Button>
              <Button
                :disabled="busy"
                @click="
                  guardDirtyReply(() => {
                    replyTarget = null;
                    replyText = '';
                    replyError = null;
                  })
                "
              >
                {{ t(locale, "cancel") }}
              </Button>
            </div>
          </form>
        </article>
      </div>
    </template>

    <ConfirmDialog
      :open="pendingSwitchAction !== null"
      :title="t(locale, 'discardChanges')"
      :message="t(locale, 'adminLetterDiscardReplyConfirm')"
      destructive
      @close="pendingSwitchAction = null"
      @confirm="
        () => {
          const action = pendingSwitchAction;
          pendingSwitchAction = null;
          action?.();
        }
      "
    />

    <ConfirmDialog
      :open="deleteTarget !== null"
      :title="t(locale, 'adminLetterDeleteTitle')"
      :message="t(locale, 'adminLetterDeleteConfirm')"
      destructive
      :busy="busy"
      :return-focus-to="deleteReturnFocus"
      @close="closeDeleteDialog"
      @confirm="
        deleteTarget && handleModerate(deleteTarget.comment.id, 'delete', deleteTarget.nextFocusId)
      "
    />
  </section>
</template>
