<script setup lang="ts">
import "~/assets/css/editor.css";

import type { Editor } from "@tiptap/core";
import { storeToRefs } from "pinia";
import { computed, defineAsyncComponent, nextTick, ref, shallowRef, toRaw, watch } from "vue";
import type {
  AdminPostDetail,
  CategorySummary,
  CategoryTreeNode,
  TagSummary,
} from "#shared/contracts";
import { docToMarkdown } from "#shared/editor/markdown";
import { normalizePenriaDoc } from "#shared/editor/tiptap";
import { t, tf } from "#shared/i18n/admin";
import type { TiptapDoc } from "#shared/schema";
import SessionNotice from "~/components/admin/SessionNotice.vue";
import { type ControlHandle, Textarea } from "~/components/ui";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { copyToClipboard } from "~/utils/format";
import { isValidSlug } from "~/utils/validation";
import EditorMenus, { type EditorMenusHandle } from "./EditorMenus.vue";
import EditorToolbar from "./EditorToolbar.vue";
import { buildRichNodeLabels, EDITOR_UI } from "./editor-helpers";
import MarkdownDrawer from "./MarkdownDrawer.vue";
import MediaPickerModal from "./MediaPickerModal.vue";
import PostPreviewModal from "./PostPreviewModal.vue";
import type { RevisionDiffSnapshot } from "./PostRevisionDiff.vue";
import PostSettingsDialog from "./PostSettingsDialog.vue";
import PostConfirmDialogs, { type PostConfirmKind } from "./workspace/PostConfirmDialogs.vue";
import PostConflictBanner from "./workspace/PostConflictBanner.vue";
import PostEditorTopBar from "./workspace/PostEditorTopBar.vue";
import PostPublishDialog from "./workspace/PostPublishDialog.vue";
import { useEditorMedia } from "./workspace/useEditorMedia";
import { usePostActions } from "./workspace/usePostActions";
import { usePostDraft } from "./workspace/usePostDraft";
import { useWorkspaceLifecycle } from "./workspace/useWorkspaceLifecycle";

const LazyPenriaEditor = defineAsyncComponent(() => import("./PenriaEditor.vue"));
const LazyPostHistoryModal = defineAsyncComponent(() => import("./PostHistoryModal.vue"));

const props = withDefaults(
  defineProps<{
    initialPost: AdminPostDetail | null;
    categories: CategorySummary[];
    categoryTree: CategoryTreeNode[];
    tags: TagSummary[];
    initialPreview?: boolean;
  }>(),
  {
    initialPreview: false,
  },
);

const emit = defineEmits<{ created: [id: string] }>();

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();

const editor = shallowRef<Editor | null>(null);
const selectionTick = ref(0);

const settingsOpen = ref(false);
const previewOpen = ref(props.initialPreview);
const historyOpen = ref(false);
const historyMounted = ref(false);
const markdownOpen = ref(false);
const publishOpen = ref(false);
const scheduleError = ref<string | null>(null);
const activeConfirm = ref<PostConfirmKind | null>(null);

const titleRef = ref<ControlHandle<HTMLTextAreaElement> | null>(null);
const settingsRef = ref<InstanceType<typeof PostSettingsDialog> | null>(null);
const publishDialogRef = ref<InstanceType<typeof PostPublishDialog> | null>(null);
const menusRef = ref<EditorMenusHandle | null>(null);

const draft = usePostDraft({
  initialPost: props.initialPost,
  categories: props.categories,
  categoryTree: props.categoryTree,
  tags: props.tags,
  locale,
  toast,
  onCreated: (id) => emit("created", id),
  onOpenSettings: () => {
    settingsOpen.value = true;
  },
  onClosePublish: () => {
    publishOpen.value = false;
  },
});

const {
  postMeta,
  manuscript,
  availableCategoryTree,
  availableTags,
  editorKey,
  savePhase,
  dirty,
  conflict,
  sessionExpired,
  actionBusy,
  reloading,
  reloadGen,
  slugError,
  reviewProtection,
  stats,
  isPublished,
  isScheduled,
  canDiscard,
  categoryName,
  liveSlug,
  statusText,
  statusTone,
  saveTone,
  saveLabel,
  publishLabel,
  performSave,
  patchManuscript,
} = draft;

const closeConfirm = () => {
  activeConfirm.value = null;
};

const {
  handleReloadLatest,
  handlePublish,
  handleConfirmWithdraw,
  handleConfirmDiscard,
  handleConfirmDelete,
  handleCreateSnapshot,
  handleRestoreRevision,
} = usePostActions({
  draft,
  locale,
  toast,
  onOpenSettings: () => {
    settingsOpen.value = true;
  },
  onFocusSlug: () => {
    requestAnimationFrame(() => settingsRef.value?.focusSlug());
  },
  onClosePublish: () => {
    publishOpen.value = false;
  },
  onCloseHistory: () => {
    historyOpen.value = false;
  },
  onCloseWithdraw: closeConfirm,
  onCloseDiscard: closeConfirm,
  onCloseDelete: closeConfirm,
  onScheduleError: (message) => {
    scheduleError.value = message;
  },
  onFocusScheduleInput: () => {
    publishDialogRef.value?.focusScheduleInput();
  },
});

const {
  mediaPickerOpen,
  mediaPickerKind,
  mediaPickerSession,
  openMediaPicker,
  closeMediaPicker,
  handleMediaSelected,
  uploadAndInsertMedia,
} = useEditorMedia({
  editor,
  onCoverSelected: (cover) => patchManuscript({ cover }),
  onSessionExpired: () => {
    sessionExpired.value = true;
  },
  onUploaded: () => {
    toast(t(locale.value, "adminMediaUploaded"), "success");
  },
  onUploadError: () => {
    toast(t(locale.value, "errorGeneric"), "error");
  },
});

const richNodeLabels = computed(() => buildRichNodeLabels(locale.value));

const menusDisabled = computed(
  () =>
    reloading.value ||
    settingsOpen.value ||
    previewOpen.value ||
    historyOpen.value ||
    markdownOpen.value ||
    mediaPickerOpen.value ||
    publishOpen.value ||
    activeConfirm.value !== null ||
    leaveConfirm.confirmOpen.value,
);

const currentDiffSnapshot = computed<RevisionDiffSnapshot>(() => ({
  title: manuscript.value.title,
  excerpt: manuscript.value.excerpt,
  coverMediaId: manuscript.value.cover?.id ?? null,
  coverName: manuscript.value.cover?.originalName ?? null,
  categoryId: manuscript.value.categoryId,
  categoryName: categoryName.value,
  tagIds: manuscript.value.tags.map((item) => item.id),
  tagNames: manuscript.value.tags.map((item) => item.name),
  // Diffing walks the whole document; skip per-node reactivity.
  contentJson: toRaw(manuscript.value.contentJson),
}));

function openHistoryModal() {
  if (!postMeta.value) return;
  historyMounted.value = true;
  historyOpen.value = true;
}

function resizeTitle() {
  const el = titleRef.value?.element;
  if (!el) return;
  el.style.height = "auto";
  if (el.scrollHeight > 0) {
    el.style.height = `${el.scrollHeight}px`;
  }
}

watch(
  () => manuscript.value.title,
  () => {
    void nextTick(resizeTitle);
  },
);

const leaveConfirm = useWorkspaceLifecycle({
  getCurrentPostId: () => postMeta.value?.id,
  shouldBlockNavigation: draft.shouldBlockNavigation,
  hasPendingSaveTimer: draft.hasPendingSaveTimer,
  onSaveShortcut: () => void performSave(),
  onResize: () => {
    resizeTitle();
    menusRef.value?.scheduleUpdate();
  },
  onScroll: () => {
    menusRef.value?.scheduleUpdate();
  },
  onLinkIntercept: (href) => {
    void leaveConfirm.requestConfirm().then((allowed) => {
      if (!allowed) return;
      draft.markAllowLeave();
      window.location.assign(href);
    });
  },
  onUnmount: draft.cancelPendingSave,
});

function openPublishDialog() {
  if (draft.isActionInFlight() || conflict.value) return;
  if (!manuscript.value.title.trim()) {
    titleRef.value?.focus();
    toast(t(locale.value, "editorNeedTitleBody"), "error");
    return;
  }
  const trimmedSlug = manuscript.value.slug.trim().toLowerCase();
  if (trimmedSlug && !isValidSlug(trimmedSlug)) {
    settingsOpen.value = true;
    slugError.value = t(locale.value, "editorMetaSlugHint");
    requestAnimationFrame(() => settingsRef.value?.focusSlug());
    return;
  }
  scheduleError.value = null;
  publishOpen.value = true;
}

function handleMarkdownImport(doc: TiptapDoc) {
  const normalized = normalizePenriaDoc(doc);
  if (editor.value) {
    // Use setContent so Cmd+Z undo stack stays intact instead of remounting.
    editor.value.commands.setContent(normalized);
  } else {
    patchManuscript({ contentJson: normalized });
    editorKey.value += 1;
  }
  toast(t(locale.value, "editorImported"), "success");
}

async function handleCopyLocalDraft() {
  const bodyMd = docToMarkdown(manuscript.value.contentJson, { dialect: "penria" });
  const heading = manuscript.value.title.trim();
  const combined = heading ? `# ${heading}\n\n${bodyMd}`.trim() : bodyMd.trim();
  const ok = await copyToClipboard(combined);
  toast(
    ok ? t(locale.value, "editorConflictCopied") : t(locale.value, "copyFailed"),
    ok ? "success" : "warning",
  );
}

function handleConfirmLeave() {
  draft.cancelPendingSave();
  leaveConfirm.confirmLeave();
}
</script>

<template>
  <div>
    <div :class="[EDITOR_UI.desk, 'pb-1']">
      <h1 class="sr-only">{{ t(locale, "editorPageTitle") }}</h1>

      <PostEditorTopBar
        :locale="locale"
        :status-text="statusText"
        :status-tone="statusTone"
        :save-label="saveLabel"
        :save-tone="saveTone"
        :save-phase="savePhase"
        :dirty="dirty"
        :conflict="conflict"
        :action-busy="actionBusy"
        :publish-label="publishLabel"
        :live-slug="liveSlug"
        :is-scheduled="isScheduled"
        :is-published="isPublished"
        :can-discard="canDiscard"
        :has-post="Boolean(postMeta)"
        @save="void performSave()"
        @open-settings="settingsOpen = true"
        @open-markdown="markdownOpen = true"
        @open-preview="previewOpen = true"
        @open-history="openHistoryModal"
        @open-publish="openPublishDialog"
        @request-withdraw="activeConfirm = 'withdraw'"
        @request-discard="activeConfirm = 'discard'"
        @request-delete="activeConfirm = 'delete'"
      />
    </div>

    <EditorToolbar
      :editor="editor"
      :locale="locale"
      :disabled="reloading"
      :selection-tick="selectionTick"
      @open-link="menusRef?.openLinkDialog()"
      @pick-media="(kind, pos) => openMediaPicker(kind, { position: pos })"
    />

    <div class="prose-column">
      <div v-if="sessionExpired" class="mb-5">
        <SessionNotice new-tab />
      </div>

      <PostConflictBanner
        v-if="conflict"
        :locale="locale"
        :review-protection="reviewProtection"
        :action-busy="actionBusy"
        @reload-latest="activeConfirm = 'reload'"
        @copy-local="void handleCopyLocalDraft()"
        @resolve="reviewProtection ? (settingsOpen = true) : (activeConfirm = 'replace')"
      />

      <label class="sr-only" for="editor-title">
        {{ t(locale, "editorTitlePlaceholder") }}
      </label>
      <Textarea
        id="editor-title"
        ref="titleRef"
        autosize
        :class="EDITOR_UI.titleInput"
        :rows="1"
        maxlength="200"
        :disabled="reloading"
        :placeholder="t(locale, 'editorTitlePlaceholder')"
        :model-value="manuscript.title"
        @update:model-value="patchManuscript({ title: $event })"
        @keydown.enter="
          if (!$event.isComposing) {
            $event.preventDefault();
            editor?.commands.focus('start');
          }
        "
      />

      <p :class="[EDITOR_UI.meta, 'mb-3 min-h-[1.65em]']">
        <template v-if="stats.wordCount > 0">
          {{
            `${stats.wordCount} · ${tf(locale, "readingMinutes", { minutes: stats.readingTimeMinutes })}`
          }}
        </template>
      </p>

      <div class="min-h-[45vh]">
        <ClientOnly>
          <LazyPenriaEditor
            :key="editorKey"
            :content="manuscript.contentJson"
            :editable="!reloading"
            :placeholder="t(locale, 'editorBodyPlaceholder')"
            :aria-label="t(locale, 'editorPageTitle')"
            :code-block-label="t(locale, 'editorToolCodeBlock')"
            :code-language-label="t(locale, 'editorCodeLanguage')"
            :plain-text-label="t(locale, 'editorCodePlainText')"
            :rich-node-labels="richNodeLabels"
            :on-key-down="(event) => menusRef?.handleEditorKeyDown(event) ?? false"
            :on-pick-media-asset="(kind, onSelect) => openMediaPicker(kind, { onSelect })"
            @ready="(ed) => (editor = ed)"
            @change="(doc) => patchManuscript({ contentJson: doc })"
            @selection-change="
              selectionTick += 1;
              menusRef?.scheduleUpdate();
            "
            @focus-change="menusRef?.scheduleUpdate()"
            @media-files="(files, instance, pos) => void uploadAndInsertMedia(files, instance, pos)"
          />
          <template #fallback>
            <p :class="EDITOR_UI.meta">{{ t(locale, "loading") }}</p>
          </template>
        </ClientOnly>
      </div>
    </div>

    <EditorMenus
      ref="menusRef"
      :editor="editor"
      :locale="locale"
      :disabled="menusDisabled"
      :selection-tick="selectionTick"
      @pick-inline-image="(pos) => openMediaPicker('image', { position: pos })"
      @pick-inline-audio="(pos) => openMediaPicker('audio', { position: pos })"
      @pick-inline-video="(pos) => openMediaPicker('video', { position: pos })"
    />

    <MediaPickerModal
      :open="mediaPickerOpen"
      :locale="locale"
      :kind="mediaPickerKind"
      :session="mediaPickerSession"
      @close="closeMediaPicker"
      @select="handleMediaSelected"
      @session-expired="sessionExpired = true"
    />

    <MarkdownDrawer
      :open="markdownOpen"
      :locale="locale"
      :title="manuscript.title"
      :content-json="manuscript.contentJson"
      :disabled="reloading || actionBusy"
      @close="markdownOpen = false"
      @import="handleMarkdownImport"
    />

    <PostSettingsDialog
      ref="settingsRef"
      :open="settingsOpen"
      :locale="locale"
      :disabled="actionBusy"
      :reload-gen="reloadGen"
      :values="manuscript"
      :confirm-protection="reviewProtection"
      :category-tree="availableCategoryTree"
      :available-tags="availableTags"
      :slug-error="slugError"
      @close="settingsOpen = false"
      @change="patchManuscript"
      @tag-created="(tag) => (availableTags = [...availableTags, tag])"
      @confirm-protection="
        reviewProtection = false;
        settingsOpen = false;
      "
      @pick-cover-from-library="openMediaPicker('image', { forCover: true })"
    />

    <PostPublishDialog
      ref="publishDialogRef"
      :open="publishOpen"
      :locale="locale"
      :title="manuscript.title"
      :slug="manuscript.slug"
      :category-name="categoryName"
      :publish-at="manuscript.publishAt"
      :is-published="isPublished"
      :is-scheduled="isScheduled"
      :busy="actionBusy"
      :schedule-error="scheduleError"
      @close="publishOpen = false"
      @clear-schedule-error="scheduleError = null"
      @submit="(mode, publishAtLocal) => void handlePublish(mode, publishAtLocal)"
    />

    <PostPreviewModal
      :open="previewOpen"
      :locale="locale"
      :title="manuscript.title"
      :excerpt="manuscript.excerpt"
      :category-name="categoryName"
      :cover="manuscript.cover"
      :content-json="manuscript.contentJson"
      :live-slug="liveSlug"
      @close="previewOpen = false"
      @session-expired="sessionExpired = true"
    />

    <LazyPostHistoryModal
      v-if="postMeta && historyMounted"
      :open="historyOpen"
      :locale="locale"
      :post-id="postMeta.id"
      :current-manuscript="currentDiffSnapshot"
      :conflict="conflict"
      :action-busy="actionBusy"
      :save-snapshot="handleCreateSnapshot"
      :restore-revision="handleRestoreRevision"
      @close="historyOpen = false"
      @session-expired="sessionExpired = true"
    />

    <PostConfirmDialogs
      :active="activeConfirm"
      :leave-open="leaveConfirm.confirmOpen.value"
      :locale="locale"
      :title="manuscript.title"
      :is-published="isPublished"
      :is-scheduled="isScheduled"
      :busy="actionBusy"
      @close="closeConfirm"
      @close-leave="leaveConfirm.cancelLeave()"
      @confirm-replace="
        closeConfirm();
        void performSave({ force: true });
      "
      @confirm-reload="
        closeConfirm();
        void handleReloadLatest();
      "
      @confirm-discard="void handleConfirmDiscard()"
      @confirm-withdraw="void handleConfirmWithdraw()"
      @confirm-delete="void handleConfirmDelete()"
      @confirm-leave="handleConfirmLeave"
    />
  </div>
</template>
