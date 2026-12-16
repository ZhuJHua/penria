<script setup lang="ts">
import "~/assets/css/editor.css";

import type { Editor } from "@tiptap/core";
import { ArrowLeft, Eye, FileCode2, ImagePlus, SlidersHorizontal } from "lucide-vue-next";
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { EMPTY_PENRIA_DOC, normalizePenriaDoc, type RichMediaAsset } from "#shared/editor/tiptap";
import { t } from "#shared/i18n";
import {
  type PageDto,
  type PageStatus,
  pageSlugSchema,
  RESERVED_PAGE_SLUGS,
  type TiptapDoc,
} from "#shared/schema";
import { AdminApiError, adminApi, type MediaSummary } from "~/utils/admin-api";
import EditorDialog from "./EditorDialog.vue";
import EditorMenus, { type EditorMenusHandle } from "./EditorMenus.vue";
import EditorSessionNotice from "./EditorSessionNotice.vue";
import EditorToolbar from "./EditorToolbar.vue";
import {
  ALLOWED_AUDIO_MIME,
  ALLOWED_IMAGE_MIME,
  ALLOWED_VIDEO_MIME,
  EDITOR_UI,
  getRichNodeLabels,
  useEditorLocale,
  useEditorToast,
} from "./editor-helpers";
import MarkdownDrawer from "./MarkdownDrawer.vue";
import MediaPickerModal from "./MediaPickerModal.vue";
import PostPreviewModal from "./PostPreviewModal.vue";

const LazyPenriaEditor = defineAsyncComponent(() => import("./PenriaEditor.vue"));

const props = defineProps<{
  initial?: PageDto;
}>();

const locale = useEditorLocale();
const { toastState, toast } = useEditorToast();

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
const mediaPickerOpen = ref(false);
const mediaPickerKind = ref<"image" | "audio" | "video">("image");
let mediaPickerPosition: number | undefined;
let mediaPickerCallback: ((asset: RichMediaAsset) => void) | null = null;

const busy = ref(false);
const error = ref("");
const dirty = ref(false);
const sessionExpired = ref(false);
const menusRef = ref<EditorMenusHandle | null>(null);

const richNodeLabels = computed(() => getRichNodeLabels(locale.value));
const published = computed(() => saved.value?.status === "published");
const invalidSlug = computed(() => !pageSlugSchema.safeParse(slug.value).success);

const statusLabel = computed(() =>
  t(
    locale.value,
    busy.value
      ? "editorStatusSaving"
      : dirty.value
        ? "editorStatusUnsaved"
        : published.value
          ? "adminStatusPublished"
          : "pageDraft",
  ),
);

const menusDisabled = computed(
  () =>
    busy.value ||
    settingsOpen.value ||
    previewOpen.value ||
    markdownOpen.value ||
    mediaPickerOpen.value,
);

const router = useRouter();
const canLeave = () =>
  !(dirty.value || busy.value) || window.confirm(t(locale.value, "editorLeaveConfirm"));
onBeforeRouteLeave(canLeave);
onBeforeRouteUpdate((to, from) => to.params.id === from.params.id || canLeave());

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value || busy.value) event.preventDefault();
}

function onGlobalKeyDown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    if (title.value.trim() && !busy.value) {
      void save(published.value ? "published" : "draft");
    }
  }
}

onMounted(() => {
  window.addEventListener("beforeunload", onBeforeUnload);
  document.addEventListener("keydown", onGlobalKeyDown);
});

onBeforeUnmount(() => {
  window.removeEventListener("beforeunload", onBeforeUnload);
  document.removeEventListener("keydown", onGlobalKeyDown);
});

async function save(status: PageStatus) {
  if (invalidSlug.value) {
    settingsOpen.value = true;
    return;
  }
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
  const origin = router.currentRoute.value.path;
  busy.value = true;
  error.value = "";
  try {
    const { page } = saved.value
      ? await adminApi.updatePage(saved.value.id, {
          ...input,
          expectedVersion: saved.value.version,
        })
      : await adminApi.createPage(input);
    saved.value = page;
    dirty.value = false;
    sessionExpired.value = false;
    toast(t(locale.value, "saved"), "success");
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
    error.value = t(
      locale.value,
      code === "slug_conflict"
        ? "slugTaken"
        : code === "version_conflict"
          ? "pageConflict"
          : "editorStatusError",
    );
  } finally {
    busy.value = false;
  }
}

function insertMediaIntoEditor(
  instance: Editor,
  media: MediaSummary,
  kind: "image" | "audio" | "video",
  position?: number,
) {
  const targetPos = position ?? instance.state.selection.from;
  const safePos = Math.min(Math.max(1, targetPos), instance.state.doc.content.size);
  if (kind === "audio") {
    instance
      .chain()
      .focus()
      .setTextSelection(safePos)
      .setAudio({
        src: media.url,
        mediaId: media.id,
        name: media.originalName,
        title: media.originalName.replace(/\.[^.]+$/, ""),
      })
      .run();
  } else if (kind === "video") {
    instance
      .chain()
      .focus()
      .setTextSelection(safePos)
      .setVideo({
        src: media.url,
        mediaId: media.id,
        name: media.originalName,
      })
      .run();
  } else {
    instance
      .chain()
      .focus()
      .setTextSelection(safePos)
      .setImage({
        src: media.url,
        mediaId: media.id,
        name: media.originalName,
        alt: media.originalName,
        width: media.width,
        height: media.height,
      })
      .run();
  }
}

async function uploadAndInsertMedia(files: File[], instance: Editor, position?: number) {
  const valid = files.filter(
    (file) =>
      ALLOWED_IMAGE_MIME.has(file.type) ||
      ALLOWED_AUDIO_MIME.has(file.type) ||
      ALLOWED_VIDEO_MIME.has(file.type),
  );
  if (valid.length === 0) {
    error.value = t(locale.value, "errorGeneric");
    return;
  }
  error.value = "";
  busy.value = true;
  let targetPos = position ?? instance.state.selection.from;
  try {
    for (const item of valid) {
      const media = await adminApi.uploadMedia(item);
      const kind: "image" | "audio" | "video" = ALLOWED_AUDIO_MIME.has(item.type)
        ? "audio"
        : ALLOWED_VIDEO_MIME.has(item.type)
          ? "video"
          : "image";
      insertMediaIntoEditor(instance, media, kind, targetPos);
      targetPos = instance.state.selection.from;
    }
    toast(t(locale.value, "adminMediaUploaded"), "success");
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

function openMediaPicker(
  kind: "image" | "audio" | "video",
  opts: {
    pos?: number;
    onSelect?: (asset: RichMediaAsset) => void;
  } = {},
) {
  mediaPickerKind.value = kind;
  mediaPickerPosition = opts.pos;
  mediaPickerCallback = opts.onSelect ?? null;
  mediaPickerOpen.value = true;
}

function handleMediaSelected(media: MediaSummary) {
  if (mediaPickerCallback) {
    const cb = mediaPickerCallback;
    mediaPickerCallback = null;
    cb({ url: media.url, id: media.id, originalName: media.originalName });
    return;
  }
  if (editor.value) {
    insertMediaIntoEditor(editor.value, media, mediaPickerKind.value, mediaPickerPosition);
  }
  mediaPickerPosition = undefined;
}

function handleMarkdownImport(doc: TiptapDoc) {
  contentJson.value = normalizePenriaDoc(doc);
  dirty.value = true;
  editorKey.value += 1;
  toast(t(locale.value, "saved"), "success");
}
</script>

<template>
  <div>
    <div :class="[EDITOR_UI.desk, 'pb-2 md:pb-3 border-b border-hairline mb-6 md:mb-8']">
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 mb-2">
        <div class="flex flex-wrap items-center gap-2">
          <a :class="EDITOR_UI.quiet" href="/admin/pages">
            <ArrowLeft :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ t(locale, "navPages") }}
          </a>
          <span :class="EDITOR_UI.meta" role="status">{{ statusLabel }}</span>
        </div>

        <fieldset
          class="border-0 m-0 p-0 min-w-0 flex flex-wrap items-center gap-1.5"
          :disabled="busy"
        >
          <button type="button" :class="EDITOR_UI.actionButton" @click="settingsOpen = true">
            <SlidersHorizontal
              :size="15"
              :stroke-width="1.65"
              class="shrink-0"
              aria-hidden="true"
            />
            {{ t(locale, "pageSettings") }}
          </button>

          <button type="button" :class="EDITOR_UI.actionButton" @click="markdownOpen = true">
            <FileCode2 :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            Markdown
          </button>

          <button type="button" :class="EDITOR_UI.actionButton" @click="previewOpen = true">
            <Eye :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ t(locale, "editorActionPreview") }}
          </button>

          <button
            type="button"
            :class="EDITOR_UI.actionButton"
            :disabled="!title.trim()"
            @click="void save('draft')"
          >
            {{ t(locale, published ? "editorActionWithdraw" : "saveDraft") }}
          </button>

          <button
            type="button"
            :class="EDITOR_UI.actionButtonPrimary"
            :disabled="!title.trim()"
            @click="void save('published')"
          >
            {{ t(locale, published ? "editorActionUpdate" : "editorActionPublish") }}
          </button>
        </fieldset>
      </div>

      <EditorToolbar
        :editor="editor"
        :locale="locale"
        :disabled="busy"
        :selection-tick="selectionTick"
        @open-link="menusRef?.openLinkDialog()"
        @pick-media="(kind, pos) => openMediaPicker(kind, { pos })"
      />
    </div>

    <div class="prose-column">
      <div v-if="sessionExpired" class="mb-5">
        <EditorSessionNotice :locale="locale" new-tab />
      </div>

      <p v-if="error" :class="[EDITOR_UI.feedbackError, 'mb-5']" role="alert" data-tone="error">
        {{ error }}
      </p>

      <input
        :class="EDITOR_UI.titleInput"
        :disabled="busy"
        maxlength="200"
        :placeholder="t(locale, 'pageTitle')"
        :aria-label="t(locale, 'pageTitle')"
        :value="title"
        @input="
          title = ($event.target as HTMLInputElement).value;
          dirty = true;
        "
        @keydown.enter="
          if (!$event.isComposing) {
            $event.preventDefault();
            editor?.commands.focus('start');
          }
        "
      >

      <div class="flex flex-wrap items-center gap-2 mb-3">
        <button type="button" :class="EDITOR_UI.quiet" @click="settingsOpen = true">
          /{{ slug || t(locale, "editorMetaSlug") }}
        </button>
        <button
          type="button"
          :class="EDITOR_UI.quiet"
          :disabled="busy"
          @click="openMediaPicker('image')"
        >
          <ImagePlus :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
          {{ t(locale, "editorToolImage") }}
        </button>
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
                dirty = true;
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
      @pick-inline-image="(pos) => openMediaPicker('image', { pos })"
      @pick-inline-audio="(pos) => openMediaPicker('audio', { pos })"
      @pick-inline-video="(pos) => openMediaPicker('video', { pos })"
    />

    <MediaPickerModal
      :open="mediaPickerOpen"
      :locale="locale"
      :kind="mediaPickerKind"
      @close="
        mediaPickerOpen = false;
        mediaPickerCallback = null;
        mediaPickerPosition = undefined;
      "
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

    <EditorDialog
      variant="drawer"
      :title="t(locale, 'pageSettings')"
      :locale="locale"
      :open="settingsOpen"
      initial-focus-selector="#page-slug-input"
      @close="settingsOpen = false"
    >
      <fieldset
        class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start"
        :disabled="busy"
        @change="dirty = true"
      >
        <div :class="EDITOR_UI.field">
          <label :class="EDITOR_UI.fieldLabel" for="page-slug-input">{{
            t(locale, "editorMetaSlug")
          }}</label>
          <input
            id="page-slug-input"
            :class="[EDITOR_UI.input, 'font-mono']"
            autocomplete="off"
            maxlength="120"
            :value="slug"
            :aria-invalid="invalidSlug ? 'true' : undefined"
            @input="
              slug = ($event.target as HTMLInputElement).value.trim().toLowerCase();
              dirty = true;
            "
          >
        </div>
        <p v-if="invalidSlug" :class="EDITOR_UI.meta" role="status">
          {{ t(locale, RESERVED_PAGE_SLUGS.has(slug) ? "slugReserved" : "slugInvalid") }}
        </p>

        <label :class="EDITOR_UI.checkline" for="show-nav">
          <input
            id="show-nav"
            type="checkbox"
            :class="EDITOR_UI.checkbox"
            :checked="showInNav"
            @change="showInNav = ($event.target as HTMLInputElement).checked"
          >
          <span>{{ t(locale, "showInNav") }}</span>
        </label>

        <div v-if="showInNav" :class="EDITOR_UI.field">
          <label :class="EDITOR_UI.fieldLabel" for="page-nav-order">{{
            t(locale, "navOrder")
          }}</label>
          <input
            id="page-nav-order"
            type="number"
            :class="EDITOR_UI.input"
            step="1"
            :value="navOrder"
            @input="navOrder = Math.trunc(Number(($event.target as HTMLInputElement).value) || 0)"
          >
        </div>

        <label :class="EDITOR_UI.checkline" for="page-comments">
          <input
            id="page-comments"
            type="checkbox"
            :class="EDITOR_UI.checkbox"
            :checked="allowComments"
            @change="allowComments = ($event.target as HTMLInputElement).checked"
          >
          <span>{{ t(locale, "editorMetaAllowComments") }}</span>
        </label>

        <div>
          <button
            type="button"
            :class="EDITOR_UI.buttonPrimary"
            :disabled="invalidSlug"
            @click="settingsOpen = false"
          >
            {{ t(locale, "editorMetaDone") }}
          </button>
        </div>
      </fieldset>
    </EditorDialog>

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
    />

    <div
      v-if="toastState"
      :class="EDITOR_UI.toast"
      :data-tone="toastState.tone"
      role="status"
      aria-live="polite"
    >
      {{ toastState.message }}
    </div>
  </div>
</template>
