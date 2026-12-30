<script setup lang="ts">
import { BookmarkPlus, RotateCcw, Trash2 } from "@lucide/vue";
import { computed, ref, shallowReactive, watch } from "vue";
import type {
  AdminPostRevisionDetail,
  AdminPostRevisionSummary,
  PreviewResponse,
} from "#shared/contracts";
import { type Locale, t, tf } from "#shared/i18n/admin";
import type { PostRevisionReason } from "#shared/schema";
import {
  Button,
  ConfirmDialog,
  Dialog,
  FeedbackNote,
  Field,
  FieldLine,
  SegmentedControl,
  type SegmentedOption,
  SemanticStamp,
} from "~/components/ui";
import { type FeedbackTone, useToastStore } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { toDatetimeLocal } from "~/utils/format";
import { EDITOR_UI } from "./editor-helpers";
import PostRevisionDiff, { type RevisionDiffSnapshot } from "./PostRevisionDiff.vue";
import { attachPreviewEnhancements } from "./preview-enhancements";
import { formatRestoreWarnings, type RestoreRevisionResult } from "./workspace/usePostActions";

const PAGE_SIZE = 50;
const MAX_LIMIT = 200;

const props = defineProps<{
  open: boolean;
  locale: Locale;
  postId: string;
  currentManuscript: RevisionDiffSnapshot;
  conflict: boolean;
  actionBusy: boolean;
  saveSnapshot: (label: string) => Promise<AdminPostRevisionSummary | null>;
  restoreRevision: (revisionId: string) => Promise<RestoreRevisionResult>;
}>();

const emit = defineEmits<{
  close: [];
  sessionExpired: [];
}>();

const { toast } = useToastStore();

const revisions = ref<AdminPostRevisionSummary[]>([]);
const hasMore = ref(false);
const listLimit = ref(PAGE_SIZE);
const listLoading = ref(false);
const listError = ref<string | null>(null);

const selectedId = ref<string | null>(null);
const viewMode = ref<"diff" | "preview">("diff");
const compareTarget = ref<"current" | "previous">("current");

const snapshotLabel = ref("");
const snapshotBusy = ref(false);
const deleteBusy = ref(false);
const confirmKind = ref<"restore" | "delete" | null>(null);

const detailCache = shallowReactive(new Map<string, AdminPostRevisionDetail>());
const previewCache = shallowReactive(new Map<string, PreviewResponse>());

const detailLoading = ref(false);
const detailError = ref<string | null>(null);

const previewLoading = ref(false);
const previewError = ref<string | null>(null);
const previewBodyRef = ref<HTMLDivElement | null>(null);

let listReqSeq = 0;
let detailReqSeq = 0;
let previewReqSeq = 0;

const previousSummary = computed<AdminPostRevisionSummary | null>(() => {
  const idx = revisions.value.findIndex((item) => item.id === selectedId.value);
  return idx < 0 ? null : (revisions.value[idx + 1] ?? null);
});

const selectedDetail = computed(() => detailCache.get(selectedId.value ?? "") ?? null);
const previousDetail = computed(() => detailCache.get(previousSummary.value?.id ?? "") ?? null);
const activePreview = computed(() => previewCache.get(selectedId.value ?? "") ?? null);

const viewModeOptions = computed<SegmentedOption<"diff" | "preview">[]>(() => [
  { value: "diff", label: t(props.locale, "editorHistoryModeDiff") },
  { value: "preview", label: t(props.locale, "editorHistoryModePreview") },
]);

const compareTargetOptions = computed<SegmentedOption<"current" | "previous">[]>(() => [
  { value: "current", label: t(props.locale, "editorHistoryCompareCurrent") },
  {
    value: "previous",
    label: t(props.locale, "editorHistoryComparePrev"),
    disabled: !previousSummary.value,
  },
]);

const dialogBusy = computed(() => props.actionBusy || deleteBusy.value || snapshotBusy.value);

function formatRevisionTime(iso: string): string {
  return toDatetimeLocal(iso).replace("T", " ");
}

function reasonTone(reason: PostRevisionReason): FeedbackTone | undefined {
  if (reason === "publish") return "success";
  if (reason === "manual") return "info";
  if (reason === "pre_restore") return "warning";
  return undefined;
}

function reasonLabel(reason: PostRevisionReason): string {
  if (reason === "publish") return t(props.locale, "editorHistoryReasonPublish");
  if (reason === "manual") return t(props.locale, "editorHistoryReasonManual");
  if (reason === "pre_restore") return t(props.locale, "editorHistoryReasonPreRestore");
  return t(props.locale, "editorHistoryReasonAuto");
}

function toDiffSnapshot(detail: AdminPostRevisionDetail): RevisionDiffSnapshot {
  return {
    title: detail.title,
    excerpt: detail.excerpt,
    coverMediaId: detail.coverMediaId,
    coverName: detail.cover?.originalName ?? null,
    categoryId: detail.categoryId,
    categoryName: detail.category?.name ?? null,
    tagIds: detail.tagIds,
    tagNames: detail.tags.map((item) => item.name),
    contentJson: detail.contentJson,
  };
}

const diff = computed(() => {
  const selected = selectedDetail.value;
  if (!selected) return null;
  const snapshot = toDiffSnapshot(selected);
  const label = formatRevisionTime(selected.createdAt);
  if (compareTarget.value === "current") {
    return {
      before: snapshot,
      beforeLabel: label,
      after: props.currentManuscript,
      afterLabel: t(props.locale, "editorHistoryCompareCurrent"),
    };
  }
  const previous = previousDetail.value;
  if (!previous) return null;
  return {
    before: toDiffSnapshot(previous),
    beforeLabel: formatRevisionTime(previous.createdAt),
    after: snapshot,
    afterLabel: label,
  };
});

const previewMissingRefsNotice = computed(() => {
  const detail = selectedDetail.value;
  if (!detail) return null;
  const details = formatRestoreWarnings(props.locale, {
    droppedCover: detail.coverMediaId !== null && !detail.cover,
    droppedCategory: detail.categoryId !== null && !detail.category,
    droppedTagCount: detail.tagIds.length - detail.tags.length,
    droppedMediaCount: 0,
  });
  return details ? tf(props.locale, "editorHistoryPreviewMissingRefs", { details }) : null;
});

function handleSessionExpired(err: unknown): boolean {
  if (!(err instanceof AdminApiError) || err.status !== 401) return false;
  emit("sessionExpired");
  emit("close");
  return true;
}

async function fetchRevisionDetail(revisionId: string) {
  const { revision } = await adminApi.getPostRevision(props.postId, revisionId);
  detailCache.set(revisionId, revision);
}

async function loadRevisions(preferredId?: string) {
  const seq = ++listReqSeq;
  listLoading.value = true;
  listError.value = null;
  try {
    const res = await adminApi.listPostRevisions(props.postId, listLimit.value);
    if (seq !== listReqSeq) return;
    revisions.value = res.revisions;
    hasMore.value = res.hasMore && listLimit.value < MAX_LIMIT;
    const candidate = preferredId ?? selectedId.value;
    if (candidate && res.revisions.some((item) => item.id === candidate)) {
      selectedId.value = candidate;
    } else {
      selectedId.value = res.revisions[0]?.id ?? null;
    }
  } catch (err) {
    if (seq !== listReqSeq || handleSessionExpired(err)) return;
    listError.value = t(props.locale, "loadFailed");
  } finally {
    if (seq === listReqSeq) {
      listLoading.value = false;
    }
  }
}

async function loadSelectedDetails() {
  const seq = ++detailReqSeq;
  const wantedIds = [
    selectedId.value,
    compareTarget.value === "previous" ? previousSummary.value?.id : null,
  ];
  const missingIds = wantedIds.filter((id): id is string => id != null && !detailCache.has(id));
  detailError.value = null;
  detailLoading.value = missingIds.length > 0;
  if (missingIds.length === 0) return;

  try {
    await Promise.all(missingIds.map(fetchRevisionDetail));
  } catch (err) {
    if (seq !== detailReqSeq || handleSessionExpired(err)) return;
    if (err instanceof AdminApiError && err.status === 404) {
      toast(t(props.locale, "editorHistoryMissing"), "warning");
      void loadRevisions();
      return;
    }
    detailError.value = t(props.locale, "loadFailed");
  } finally {
    if (seq === detailReqSeq) {
      detailLoading.value = false;
    }
  }
}

async function loadPreview(detail: AdminPostRevisionDetail) {
  const seq = ++previewReqSeq;
  previewError.value = null;
  previewLoading.value = !previewCache.has(detail.id);
  if (!previewLoading.value) return;

  try {
    const res = await adminApi.previewPost({
      title: detail.title,
      contentJson: detail.contentJson,
    });
    if (import.meta.client && res.hasMath) {
      await import("katex/dist/katex.min.css");
    }
    previewCache.set(detail.id, res);
  } catch (err) {
    if (seq !== previewReqSeq || handleSessionExpired(err)) return;
    previewError.value = t(props.locale, "errorGeneric");
  } finally {
    if (seq === previewReqSeq) {
      previewLoading.value = false;
    }
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      detailCache.clear();
      previewCache.clear();
      revisions.value = [];
      hasMore.value = false;
      listLimit.value = PAGE_SIZE;
      selectedId.value = null;
      viewMode.value = "diff";
      compareTarget.value = "current";
      snapshotLabel.value = "";
      confirmKind.value = null;
      void loadRevisions();
    } else {
      listReqSeq += 1;
      detailReqSeq += 1;
      previewReqSeq += 1;
      confirmKind.value = null;
    }
  },
  { immediate: true },
);

watch(previousSummary, (prev) => {
  if (!prev && compareTarget.value === "previous") {
    compareTarget.value = "current";
  }
});

watch([selectedId, compareTarget, () => previousSummary.value?.id], () => {
  if (props.open) {
    void loadSelectedDetails();
  }
});

watch([viewMode, selectedDetail], ([mode, detail]) => {
  if (props.open && mode === "preview" && detail) {
    void loadPreview(detail);
  } else {
    previewReqSeq += 1;
    previewLoading.value = false;
    previewError.value = null;
  }
});

watch(
  [previewBodyRef, activePreview, viewMode],
  ([root, result, mode], _, onCleanup) => {
    if (mode === "preview" && root && result) {
      onCleanup(attachPreviewEnhancements(root, () => props.locale));
    }
  },
  { flush: "post" },
);

async function handleLoadMore() {
  listLimit.value = Math.min(listLimit.value + PAGE_SIZE, MAX_LIMIT);
  await loadRevisions();
}

async function handleSaveSnapshot() {
  if (props.conflict || dialogBusy.value) return;
  snapshotBusy.value = true;
  try {
    const created = await props.saveSnapshot(snapshotLabel.value);
    if (!created) return;
    snapshotLabel.value = "";
    await loadRevisions(created.id);
  } finally {
    snapshotBusy.value = false;
  }
}

async function handleConfirmRestore() {
  const id = selectedId.value;
  if (!id || props.conflict || props.actionBusy) return;
  const result = await props.restoreRevision(id);
  confirmKind.value = null;
  if (result === "missing") {
    await loadRevisions();
  }
}

async function handleConfirmDelete() {
  const id = selectedId.value;
  if (!id || dialogBusy.value) return;
  deleteBusy.value = true;
  try {
    await adminApi.deletePostRevision(props.postId, id);
    confirmKind.value = null;
    const idx = revisions.value.findIndex((item) => item.id === id);
    const remaining = revisions.value.filter((item) => item.id !== id);
    revisions.value = remaining;
    selectedId.value = remaining[idx]?.id ?? remaining[idx - 1]?.id ?? null;
    toast(t(props.locale, "editorHistoryDeleted"), "info");
  } catch (err) {
    confirmKind.value = null;
    if (handleSessionExpired(err)) return;
    if (err instanceof AdminApiError && err.status === 404) {
      toast(t(props.locale, "editorHistoryMissing"), "warning");
      await loadRevisions();
      return;
    }
    toast(t(props.locale, "errorGeneric"), "error");
  } finally {
    deleteBusy.value = false;
  }
}
</script>

<template>
  <Dialog
    id="dialog-post-history"
    :open="open"
    :title="t(locale, 'editorHistoryTitle')"
    class="sm:w-[min(1120px,calc(100%-40px))] max-h-[min(88dvh,820px)]"
    :dismissible="!dialogBusy"
    @close="!dialogBusy && emit('close')"
  >
    <div
      class="grid grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)] gap-4 md:gap-5 md:h-[min(70dvh,640px)] min-h-0"
    >
      <!-- Left rail: snapshot form + revision timeline -->
      <aside class="flex flex-col min-h-0 md:border-e md:border-hairline md:pe-4 gap-3">
        <form
          class="grid gap-2 shrink-0 pb-3 border-b border-hairline"
          @submit.prevent="void handleSaveSnapshot()"
        >
          <Field class="md:[&_input]:min-h-9 md:[&_input]:py-1.5">
            <FieldLine>
              <input
                v-model="snapshotLabel"
                type="text"
                maxlength="120"
                :placeholder="t(locale, 'editorHistorySnapshotPlaceholder')"
                :aria-label="t(locale, 'editorHistorySnapshotPlaceholder')"
                :disabled="conflict || dialogBusy"
              >
              <Button type="submit" :disabled="conflict || dialogBusy">
                <BookmarkPlus :size="14" class="shrink-0" aria-hidden="true" />
                {{
                  snapshotBusy
                    ? t(locale, "editorHistorySavingSnapshot")
                    : t(locale, "editorHistorySaveSnapshot")
                }}
              </Button>
            </FieldLine>
          </Field>
        </form>

        <div
          class="flex-1 min-h-0 overflow-y-auto overscroll-contain max-h-[240px] md:max-h-none grid content-start gap-2 pe-0.5"
        >
          <p v-if="listLoading && revisions.length === 0" :class="EDITOR_UI.meta">
            {{ t(locale, "loading") }}
          </p>

          <div v-else-if="listError" class="grid gap-2 content-start">
            <FeedbackNote tone="error" role="alert">{{ listError }}</FeedbackNote>
            <Button class="w-fit" @click="void loadRevisions()">
              {{ t(locale, "retry") }}
            </Button>
          </div>

          <p v-else-if="revisions.length === 0" :class="EDITOR_UI.meta">
            {{ t(locale, "editorHistoryEmpty") }}
          </p>

          <template v-else>
            <ul
              class="list-none m-0 p-0 grid gap-1.5"
              :aria-label="t(locale, 'editorHistoryTimelineLabel')"
            >
              <li v-for="rev in revisions" :key="rev.id">
                <button
                  type="button"
                  class="w-full text-start grid gap-1 px-2.5 py-2 border rounded-[2px] transition-colors duration-150 ease-ink"
                  :class="
                    rev.id === selectedId
                      ? 'bg-inset border-(--control-edge)'
                      : 'bg-paper border-hairline hover:bg-inset'
                  "
                  :aria-current="rev.id === selectedId ? 'true' : undefined"
                  @click="selectedId = rev.id"
                >
                  <span class="flex items-center justify-between gap-2 min-w-0">
                    <SemanticStamp :tone="reasonTone(rev.reason)" :show-icon="false">
                      {{ reasonLabel(rev.reason) }}
                    </SemanticStamp>
                    <time
                      :datetime="rev.createdAt"
                      :class="[EDITOR_UI.meta, 'text-[12px] shrink-0']"
                    >
                      {{ formatRevisionTime(rev.createdAt) }}
                    </time>
                  </span>
                  <span v-if="rev.label" class="text-[13.5px] font-ui-medium text-ink truncate">
                    {{ rev.label }}
                  </span>
                  <span class="text-[13px] text-secondary truncate">
                    {{ rev.title.trim() || t(locale, "untitled") }}
                  </span>
                </button>
              </li>
            </ul>

            <Button
              v-if="hasMore"
              class="w-full mt-1"
              :disabled="listLoading"
              @click="void handleLoadMore()"
            >
              {{ listLoading ? t(locale, "loading") : t(locale, "editorHistoryLoadMore") }}
            </Button>
          </template>
        </div>
      </aside>

      <!-- Right pane: diff / preview + actions -->
      <section class="flex flex-col min-w-0 min-h-0 gap-3">
        <p v-if="!selectedId" :class="[EDITOR_UI.meta, 'py-6']">
          {{ t(locale, "editorHistoryEmpty") }}
        </p>

        <template v-else>
          <div
            class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-hairline shrink-0"
          >
            <div class="flex flex-wrap items-center gap-2 min-w-0">
              <SegmentedControl
                v-model="viewMode"
                group-id="post-history-view-mode"
                :label="t(locale, 'editorHistoryViewMode')"
                :options="viewModeOptions"
              />
              <SegmentedControl
                v-if="viewMode === 'diff'"
                v-model="compareTarget"
                group-id="post-history-compare-target"
                :label="t(locale, 'editorHistoryCompareWith')"
                :options="compareTargetOptions"
              />
            </div>

            <div class="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                variant="primary"
                :disabled="conflict || dialogBusy || !selectedDetail"
                @click="confirmKind = 'restore'"
              >
                <RotateCcw :size="14" class="shrink-0" aria-hidden="true" />
                {{
                  actionBusy
                    ? t(locale, "editorHistoryRestoring")
                    : t(locale, "editorHistoryRestore")
                }}
              </Button>
              <Button
                tone="error"
                :disabled="dialogBusy"
                :aria-label="t(locale, 'editorHistoryDelete')"
                @click="confirmKind = 'delete'"
              >
                <Trash2 :size="14" class="shrink-0" aria-hidden="true" />
                {{ t(locale, "delete") }}
              </Button>
            </div>
          </div>

          <div class="flex-1 min-h-0 overflow-y-auto overscroll-contain pe-0.5">
            <p v-if="detailLoading && !selectedDetail" :class="EDITOR_UI.meta">
              {{ t(locale, "loading") }}
            </p>

            <div v-else-if="detailError" class="grid gap-2 content-start">
              <FeedbackNote tone="error" role="alert">{{ detailError }}</FeedbackNote>
              <Button class="w-fit" @click="void loadSelectedDetails()">
                {{ t(locale, "retry") }}
              </Button>
            </div>

            <template v-else-if="selectedDetail">
              <template v-if="viewMode === 'diff'">
                <p
                  v-if="detailLoading && compareTarget === 'previous' && !previousDetail"
                  :class="EDITOR_UI.meta"
                >
                  {{ t(locale, "loading") }}
                </p>
                <PostRevisionDiff v-else-if="diff" :locale="locale" v-bind="diff" />
              </template>

              <div v-else class="grid gap-4 content-start min-w-0">
                <FeedbackNote v-if="previewMissingRefsNotice" tone="warning">
                  {{ previewMissingRefsNotice }}
                </FeedbackNote>

                <div
                  v-if="selectedDetail.category || selectedDetail.tags.length > 0"
                  class="flex flex-wrap items-center gap-2"
                >
                  <span v-if="selectedDetail.category" :class="EDITOR_UI.meta">
                    {{ selectedDetail.category.name }}
                  </span>
                  <SemanticStamp
                    v-for="tag in selectedDetail.tags"
                    :key="tag.id"
                    :show-icon="false"
                  >
                    {{ tag.name }}
                  </SemanticStamp>
                </div>

                <h3
                  class="font-serif font-reading-semibold text-[26px] leading-[1.3] md:leading-[1.25] tracking-normal [overflow-wrap:anywhere]"
                >
                  {{ selectedDetail.title.trim() || t(locale, "untitled") }}
                </h3>

                <p v-if="selectedDetail.excerpt.trim()" :class="EDITOR_UI.meta">
                  {{ selectedDetail.excerpt }}
                </p>

                <figure v-if="selectedDetail.cover" class="m-0 mb-2">
                  <img
                    :src="selectedDetail.cover.url"
                    :alt="selectedDetail.cover.originalName"
                    :width="selectedDetail.cover.width ?? undefined"
                    :height="selectedDetail.cover.height ?? undefined"
                    class="block w-full h-auto max-h-[min(40dvh,280px)] object-cover rounded-[2px]"
                  >
                </figure>

                <p v-if="previewLoading" :class="EDITOR_UI.meta">{{ t(locale, "loading") }}</p>
                <div v-else-if="previewError" class="grid gap-2 content-start">
                  <FeedbackNote tone="error" role="alert">{{ previewError }}</FeedbackNote>
                  <Button class="w-fit" @click="void loadPreview(selectedDetail)">
                    {{ t(locale, "retry") }}
                  </Button>
                </div>
                <template v-else-if="activePreview">
                  <!-- eslint-disable-next-line vue/no-v-html -->
                  <!-- Enhancers need fresh DOM; Vue would reuse it when two revisions render the same HTML. -->
                  <div
                    :key="selectedDetail.id"
                    ref="previewBodyRef"
                    class="penria-prose"
                    v-html="activePreview.html"
                  />
                </template>
              </div>
            </template>
          </div>
        </template>
      </section>
    </div>
  </Dialog>

  <ConfirmDialog
    :open="confirmKind === 'restore'"
    :title="t(locale, 'editorHistoryRestoreTitle')"
    :message="t(locale, 'editorHistoryRestoreConfirm')"
    :confirm-label="t(locale, 'editorHistoryRestore')"
    :busy="actionBusy"
    @close="confirmKind = null"
    @confirm="void handleConfirmRestore()"
  />

  <ConfirmDialog
    :open="confirmKind === 'delete'"
    :title="t(locale, 'editorHistoryDeleteTitle')"
    :message="t(locale, 'editorHistoryDeleteConfirm')"
    :confirm-label="t(locale, 'delete')"
    destructive
    :busy="deleteBusy"
    @close="confirmKind = null"
    @confirm="void handleConfirmDelete()"
  />
</template>
