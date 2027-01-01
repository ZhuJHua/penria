<script setup lang="ts">
import "~/assets/css/editor.css";

import { ArrowLeft, Eye, FileCode2, ImagePlus, SlidersHorizontal } from "@lucide/vue";
import type { Editor } from "@tiptap/core";
import { storeToRefs } from "pinia";
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import { docToMarkdown } from "#shared/editor/markdown";
import { EMPTY_PENRIA_DOC, normalizePenriaDoc } from "#shared/editor/tiptap";
import { t } from "#shared/i18n/admin";
import {
  type PageDto,
  type PageStatus,
  pageSlugSchema,
  RESERVED_PAGE_SLUGS,
  type TiptapDoc,
} from "#shared/schema";
import SessionNotice from "~/components/admin/SessionNotice.vue";
import {
  Button,
  ConfirmDialog,
  type ControlHandle,
  Dialog,
  FeedbackNote,
  Field,
  Input,
  LinkButton,
  NumberInput,
  Stamp,
  Switch,
  Textarea,
} from "~/components/ui";
import { useLeaveConfirm } from "~/composables/useLeaveConfirm";
import { useSiteStore } from "~/stores/site";
import { type FeedbackTone, useToastStore } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { copyToClipboard } from "~/utils/format";
import EditorMenus, { type EditorMenusHandle } from "./EditorMenus.vue";
import EditorToolbar from "./EditorToolbar.vue";
import { buildRichNodeLabels, EDITOR_UI } from "./editor-helpers";
import MarkdownDrawer from "./MarkdownDrawer.vue";
import MediaPickerModal from "./MediaPickerModal.vue";
import PostPreviewModal from "./PostPreviewModal.vue";
import PostConflictBanner from "./workspace/PostConflictBanner.vue";
import { useEditorMedia } from "./workspace/useEditorMedia";

const LazyPenriaEditor = defineAsyncComponent(() => import("./PenriaEditor.vue"));

const props = defineProps<{
  initial?: PageDto;
}>();

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();

const saved = ref<PageDto | undefined>(props.initial);
const title = ref(props.initial?.title ?? "");
const slug = ref(props.initial?.slug ?? "");
const showInNav = ref(props.initial?.showInNav ?? false);
const navOrder = ref(props.initial?.navOrder ?? 0);
const allowComments = ref(props.initial?.allowComments ?? false);
const contentJson = ref<TiptapDoc>(
  props.initial?.contentJson
    ? normalizePenriaDoc(props.initial.contentJson)
    : structuredClone(EMPTY_PENRIA_DOC),
);

const editorKey = ref(0);
const editor = shallowRef<Editor | null>(null);
const selectionTick = ref(0);
const settingsOpen = ref(false);
const previewOpen = ref(false);
const markdownOpen = ref(false);

const busy = ref(false);
const error = ref("");
const dirty = ref(false);
const conflict = ref(false);
const sessionExpired = ref(false);

type PageConfirmKind = "withdraw" | "reload" | "replace";
const activeConfirm = ref<PageConfirmKind | null>(null);
let allowLeave = false;
let editSeq = 0;
let lastTargetStatus: PageStatus = props.initial?.status === "published" ? "published" : "draft";

const titleRef = ref<ControlHandle<HTMLTextAreaElement> | null>(null);
const menusRef = ref<EditorMenusHandle | null>(null);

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
  stopOnFirstError: true,
  onSessionExpired: () => {
    sessionExpired.value = true;
  },
  onUploaded: () => {
    toast(t(locale.value, "adminMediaUploaded"), "success");
  },
  onUploadError: () => {
    error.value = t(locale.value, "errorGeneric");
  },
  onBusyChange: (isBusy) => {
    if (isBusy) error.value = "";
    busy.value = isBusy;
  },
});

const richNodeLabels = computed(() => buildRichNodeLabels(locale.value));
const published = computed(() => saved.value?.status === "published");
const invalidSlug = computed(() => !pageSlugSchema.safeParse(slug.value).success);

const slugError = computed<string | null>(() => {
  if (!invalidSlug.value) return null;
  return t(locale.value, RESERVED_PAGE_SLUGS.has(slug.value) ? "slugReserved" : "slugInvalid");
});

const statusLabel = computed(() =>
  t(
    locale.value,
    conflict.value
      ? "editorStatusError"
      : busy.value
        ? "editorStatusSaving"
        : dirty.value
          ? "editorStatusUnsaved"
          : published.value
            ? "adminStatusPublished"
            : "pageDraft",
  ),
);

const statusTone = computed<FeedbackTone | undefined>(() =>
  conflict.value
    ? "error"
    : busy.value
      ? "info"
      : dirty.value
        ? "warning"
        : published.value
          ? "success"
          : undefined,
);

const menusDisabled = computed(
  () =>
    busy.value ||
    settingsOpen.value ||
    previewOpen.value ||
    markdownOpen.value ||
    mediaPickerOpen.value ||
    activeConfirm.value !== null ||
    leaveConfirm.confirmOpen.value,
);

function markDirty() {
  editSeq += 1;
  dirty.value = true;
}

function resizeTitle() {
  const el = titleRef.value?.element;
  if (!el) return;
  el.style.height = "auto";
  if (el.scrollHeight > 0) {
    el.style.height = `${el.scrollHeight}px`;
  }
}

watch(title, () => {
  void nextTick(resizeTitle);
});

const router = useRouter();
const shouldBlockNavigation = () => !allowLeave && (dirty.value || busy.value || conflict.value);
const leaveConfirm = useLeaveConfirm({ isDirty: shouldBlockNavigation });
onBeforeRouteUpdate((to, from) =>
  to.params.id === from.params.id || to.params.id === saved.value?.id || !shouldBlockNavigation()
    ? true
    : leaveConfirm.requestConfirm(),
);

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (shouldBlockNavigation()) event.preventDefault();
}

function onGlobalKeyDown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    if (title.value.trim() && !busy.value && !conflict.value) {
      void save(published.value ? "published" : "draft");
    }
  }
}

function onResize() {
  resizeTitle();
  menusRef.value?.scheduleUpdate();
}

function onScroll() {
  menusRef.value?.scheduleUpdate();
}

function onDocumentClick(event: MouseEvent) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey ||
    !shouldBlockNavigation()
  ) {
    return;
  }
  const link =
    event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
  if (
    !link ||
    link.target === "_blank" ||
    link.hasAttribute("download") ||
    link.getAttribute("href")?.startsWith("#") ||
    link.isContentEditable
  ) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const href = link.href;
  void leaveConfirm.requestConfirm().then((allowed) => {
    if (!allowed) return;
    allowLeave = true;
    dirty.value = false;
    conflict.value = false;
    window.location.assign(href);
  });
}

onMounted(() => {
  onResize();
  document.fonts?.ready.then(onResize);
  window.addEventListener("resize", onResize);
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("beforeunload", onBeforeUnload);
  document.addEventListener("click", onDocumentClick, { capture: true });
  document.addEventListener("keydown", onGlobalKeyDown);
});

onBeforeUnmount(() => {
  window.removeEventListener("resize", onResize);
  window.removeEventListener("scroll", onScroll);
  window.removeEventListener("beforeunload", onBeforeUnload);
  document.removeEventListener("click", onDocumentClick, { capture: true });
  document.removeEventListener("keydown", onGlobalKeyDown);
});

async function save(status: PageStatus, opts: { forceVersion?: number } = {}) {
  if (busy.value) return;
  if (invalidSlug.value) {
    settingsOpen.value = true;
    return;
  }
  lastTargetStatus = status;
  const submittedSeq = editSeq;
  const input = {
    title: title.value,
    slug: slug.value,
    contentJson: contentJson.value,
    status,
    showInNav: showInNav.value,
    navOrder: navOrder.value,
    allowComments: allowComments.value,
  };
  const creating = !saved.value;
  const wasPublished = published.value;
  const origin = router.currentRoute.value.path;
  busy.value = true;
  error.value = "";
  try {
    const { page } = saved.value
      ? await adminApi.updatePage(saved.value.id, {
          ...input,
          expectedVersion: opts.forceVersion ?? saved.value.version,
        })
      : await adminApi.createPage(input);
    saved.value = page;
    conflict.value = false;
    sessionExpired.value = false;
    if (editSeq === submittedSeq) {
      dirty.value = false;
    }
    toast(
      t(
        locale.value,
        status === "draft" && wasPublished && opts.forceVersion === undefined
          ? "editorWithdrawSuccess"
          : "saved",
      ),
      status === "draft" && wasPublished && opts.forceVersion === undefined ? "info" : "success",
    );
    if (creating && router.currentRoute.value.path === origin) {
      busy.value = false;
      await router.replace(`/admin/pages/${encodeURIComponent(page.id)}`);
    }
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      sessionExpired.value = true;
      return;
    }
    const code = err instanceof AdminApiError ? err.code : "";
    if (code === "version_conflict") {
      conflict.value = true;
      error.value = "";
      return;
    }
    error.value = t(locale.value, code === "slug_conflict" ? "slugTaken" : "editorStatusError");
  } finally {
    busy.value = false;
  }
}

async function handleReloadLatest() {
  if (!saved.value || busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const { page } = await adminApi.getPage(saved.value.id);
    saved.value = page;
    title.value = page.title;
    slug.value = page.slug;
    showInNav.value = page.showInNav;
    navOrder.value = page.navOrder;
    allowComments.value = page.allowComments;
    contentJson.value = normalizePenriaDoc(page.contentJson);
    editorKey.value += 1;
    conflict.value = false;
    dirty.value = false;
    sessionExpired.value = false;
    toast(t(locale.value, "editorReloaded"), "success");
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      sessionExpired.value = true;
      return;
    }
    error.value = t(locale.value, "errorGeneric");
  } finally {
    busy.value = false;
  }
}

async function handleOverwriteServer() {
  if (!saved.value || busy.value) return;
  busy.value = true;
  error.value = "";
  let latestVersion: number;
  let latestStatus: "draft" | "published";
  try {
    const { page } = await adminApi.getPage(saved.value.id);
    latestVersion = page.version;
    latestStatus = page.status;
  } catch (err) {
    busy.value = false;
    if (err instanceof AdminApiError && err.status === 401) {
      sessionExpired.value = true;
      return;
    }
    error.value = t(locale.value, "errorGeneric");
    return;
  }
  busy.value = false;
  // Preserve the server's current publication status so content overwrite never silently publishes or withdraws a live page.
  await save(latestStatus, { forceVersion: latestVersion });
}

async function handleCopyLocalDraft() {
  const bodyMd = docToMarkdown(contentJson.value, { dialect: "penria" });
  const heading = title.value.trim();
  const combined = heading ? `# ${heading}\n\n${bodyMd}`.trim() : bodyMd.trim();
  const ok = await copyToClipboard(combined);
  toast(
    ok ? t(locale.value, "editorConflictCopied") : t(locale.value, "copyFailed"),
    ok ? "success" : "warning",
  );
}

function handleDraftOrWithdrawClick() {
  if (published.value) {
    activeConfirm.value = "withdraw";
    return;
  }
  void save("draft");
}

function handleMarkdownImport(doc: TiptapDoc) {
  const normalized = normalizePenriaDoc(doc);
  if (editor.value) {
    editor.value.commands.setContent(normalized);
  } else {
    contentJson.value = normalized;
    markDirty();
    editorKey.value += 1;
  }
  toast(t(locale.value, "editorImported"), "success");
}
</script>

<template>
  <div>
    <div :class="[EDITOR_UI.desk, 'pb-1']">
      <h1 class="sr-only">
        {{ saved ? title.trim() || t(locale, "untitled") : t(locale, "newPage") }}
      </h1>

      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 mb-2">
        <div class="flex flex-wrap items-center gap-2">
          <LinkButton variant="quiet" href="/admin/pages">
            <ArrowLeft :size="15" class="shrink-0" aria-hidden="true" />
            {{ t(locale, "navPages") }}
          </LinkButton>
          <Stamp :tone="statusTone" :show-icon="false">
            {{ statusLabel }}
          </Stamp>
        </div>

        <fieldset
          class="border-0 m-0 p-0 min-w-0 flex flex-wrap items-center gap-1.5"
          :disabled="busy"
        >
          <Button :class="EDITOR_UI.actionButton" @click="settingsOpen = true">
            <SlidersHorizontal :size="15" class="shrink-0" aria-hidden="true" />
            {{ t(locale, "pageSettings") }}
          </Button>

          <Button :class="EDITOR_UI.actionButton" @click="markdownOpen = true">
            <FileCode2 :size="15" class="shrink-0" aria-hidden="true" />
            Markdown
          </Button>

          <Button :class="EDITOR_UI.actionButton" @click="previewOpen = true">
            <Eye :size="15" class="shrink-0" aria-hidden="true" />
            {{ t(locale, "editorActionPreview") }}
          </Button>

          <Button
            :class="EDITOR_UI.actionButton"
            :disabled="!title.trim() || conflict"
            @click="handleDraftOrWithdrawClick"
          >
            {{ t(locale, published ? "editorActionWithdraw" : "saveDraft") }}
          </Button>

          <Button
            variant="primary"
            :class="EDITOR_UI.actionButton"
            :disabled="!title.trim() || conflict"
            @click="void save('published')"
          >
            {{ t(locale, published ? "editorActionUpdate" : "editorActionPublish") }}
          </Button>
        </fieldset>
      </div>
    </div>

    <EditorToolbar
      :editor="editor"
      :locale="locale"
      :disabled="busy"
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
        :review-protection="false"
        :action-busy="busy"
        @reload-latest="activeConfirm = 'reload'"
        @copy-local="void handleCopyLocalDraft()"
        @resolve="activeConfirm = 'replace'"
      />

      <FeedbackNote v-if="error" tone="error" role="alert" class="mb-5">
        {{ error }}
      </FeedbackNote>

      <label class="sr-only" for="page-editor-title">
        {{ t(locale, "pageTitle") }}
      </label>
      <Textarea
        id="page-editor-title"
        ref="titleRef"
        autosize
        :class="EDITOR_UI.titleInput"
        :rows="1"
        :disabled="busy"
        maxlength="200"
        :placeholder="t(locale, 'pageTitle')"
        :model-value="title"
        @update:model-value="
          title = $event;
          markDirty();
        "
        @keydown.enter="
          if (!$event.isComposing) {
            $event.preventDefault();
            editor?.commands.focus('start');
          }
        "
      />

      <div class="flex flex-wrap items-center gap-2 mb-3 min-w-0">
        <Button
          variant="quiet"
          class="min-w-0 max-w-full"
          :disabled="busy"
          @click="settingsOpen = true"
        >
          <span class="min-w-0 truncate">/{{ slug || t(locale, "editorMetaSlug") }}</span>
        </Button>
        <Button variant="quiet" :disabled="busy" @click="openMediaPicker('image')">
          <ImagePlus :size="15" class="shrink-0" aria-hidden="true" />
          {{ t(locale, "editorToolImage") }}
        </Button>
      </div>

      <div class="min-h-[45vh]">
        <ClientOnly>
          <LazyPenriaEditor
            :key="editorKey"
            :content="contentJson"
            :editable="!busy"
            :placeholder="t(locale, 'editorBodyPlaceholder')"
            :aria-label="t(locale, 'pageBody')"
            :code-block-label="t(locale, 'editorToolCodeBlock')"
            :code-language-label="t(locale, 'editorCodeLanguage')"
            :plain-text-label="t(locale, 'editorCodePlainText')"
            :rich-node-labels="richNodeLabels"
            :on-key-down="(event) => menusRef?.handleEditorKeyDown(event) ?? false"
            :on-pick-media-asset="(kind, onSelect) => openMediaPicker(kind, { onSelect })"
            @ready="(ed) => (editor = ed)"
            @change="
              (doc) => {
                contentJson = doc;
                markDirty();
              }
            "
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
      :title="title"
      :content-json="contentJson"
      :disabled="busy"
      @close="markdownOpen = false"
      @import="handleMarkdownImport"
    />

    <Dialog
      variant="drawer"
      :title="t(locale, 'pageSettings')"
      :open="settingsOpen"
      initial-focus-selector="#page-slug-input"
      @close="settingsOpen = false"
    >
      <fieldset class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start" :disabled="busy">
        <Field :label="t(locale, 'editorMetaSlug')" html-for="page-slug-input" :error="slugError">
          <Input
            id="page-slug-input"
            monospace
            autocomplete="off"
            maxlength="120"
            :disabled="busy"
            :model-value="slug"
            @update:model-value="
              slug = $event.trim().toLowerCase();
              markDirty();
            "
          />
        </Field>

        <Switch
          id="show-nav"
          :model-value="showInNav"
          :label="t(locale, 'showInNav')"
          :disabled="busy"
          @update:model-value="
            showInNav = $event;
            markDirty();
          "
        />

        <Field v-if="showInNav" :label="t(locale, 'navOrder')" html-for="page-nav-order">
          <NumberInput
            id="page-nav-order"
            :model-value="navOrder"
            :step="1"
            :disabled="busy"
            :locale="locale"
            @update:model-value="
              navOrder = Math.trunc($event ?? 0);
              markDirty();
            "
          />
        </Field>

        <Switch
          id="page-comments"
          :model-value="allowComments"
          :label="t(locale, 'editorMetaAllowComments')"
          :disabled="busy"
          @update:model-value="
            allowComments = $event;
            markDirty();
          "
        />

        <div>
          <Button variant="primary" :disabled="invalidSlug" @click="settingsOpen = false">
            {{ t(locale, "editorMetaDone") }}
          </Button>
        </div>
      </fieldset>
    </Dialog>

    <PostPreviewModal
      is-page
      :open="previewOpen"
      :locale="locale"
      :title="title"
      :content-json="contentJson"
      excerpt=""
      :category-name="null"
      :cover="null"
      :live-slug="published && saved ? saved.slug : null"
      @close="previewOpen = false"
      @session-expired="sessionExpired = true"
    />

    <ConfirmDialog
      :open="activeConfirm === 'withdraw'"
      :title="t(locale, 'editorActionWithdraw')"
      :message="t(locale, 'editorWithdrawPageConfirm')"
      :busy="busy"
      @close="activeConfirm = null"
      @confirm="
        activeConfirm = null;
        void save('draft');
      "
    />

    <ConfirmDialog
      :open="activeConfirm === 'reload'"
      :title="t(locale, 'editorConflictLoadServer')"
      :message="t(locale, 'editorConfirmReload')"
      :confirm-label="t(locale, 'editorConflictLoadServer')"
      destructive
      :busy="busy"
      @close="activeConfirm = null"
      @confirm="
        activeConfirm = null;
        void handleReloadLatest();
      "
    />

    <ConfirmDialog
      :open="activeConfirm === 'replace'"
      :title="t(locale, 'editorConflictReplaceTitle')"
      :message="t(locale, 'editorConflictReplaceConfirm')"
      :confirm-label="t(locale, 'editorConflictReplaceServer')"
      destructive
      :busy="busy"
      @close="activeConfirm = null"
      @confirm="
        activeConfirm = null;
        void handleOverwriteServer();
      "
    />

    <ConfirmDialog
      :open="leaveConfirm.confirmOpen.value"
      :title="t(locale, 'editorStatusUnsaved')"
      :message="t(locale, 'editorUnsavedLeave')"
      destructive
      @close="leaveConfirm.cancelLeave()"
      @confirm="leaveConfirm.confirmLeave()"
    />
  </div>
</template>
