<script setup lang="ts">
import "~/assets/css/editor.css";

import type { Editor } from "@tiptap/core";
import { ArrowLeft, Eye, FileCode2, ImagePlus, SlidersHorizontal } from "lucide-vue-next";
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { EMPTY_PENRIA_DOC, normalizePenriaDoc } from "#shared/editor/tiptap";
import { t } from "#shared/i18n";
import {
  type PageDto,
  type PageStatus,
  pageSlugSchema,
  RESERVED_PAGE_SLUGS,
  type TiptapDoc,
} from "#shared/schema";
import SessionNotice from "~/components/admin/SessionNotice.vue";
import { Button, Checkline, Dialog, FeedbackNote, Field, LinkButton } from "~/components/ui";
import { useToast } from "~/composables/useToast";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { getRichNodeLabels } from "~/utils/format";
import EditorMenus, { type EditorMenusHandle } from "./EditorMenus.vue";
import EditorToolbar from "./EditorToolbar.vue";
import { EDITOR_UI, useEditorLocale } from "./editor-helpers";
import MarkdownDrawer from "./MarkdownDrawer.vue";
import MediaPickerModal from "./MediaPickerModal.vue";
import PostPreviewModal from "./PostPreviewModal.vue";
import { useEditorMedia } from "./workspace/useEditorMedia";

const LazyPenriaEditor = defineAsyncComponent(() => import("./PenriaEditor.vue"));

const props = defineProps<{
  initial?: PageDto;
}>();

const locale = useEditorLocale();
const { toast } = useToast();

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
const sessionExpired = ref(false);
const menusRef = ref<EditorMenusHandle | null>(null);

const {
  mediaPickerOpen,
  mediaPickerKind,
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
          <LinkButton variant="quiet" href="/admin/pages">
            <ArrowLeft :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ t(locale, "navPages") }}
          </LinkButton>
          <span :class="EDITOR_UI.meta" role="status">{{ statusLabel }}</span>
        </div>

        <fieldset
          class="border-0 m-0 p-0 min-w-0 flex flex-wrap items-center gap-1.5"
          :disabled="busy"
        >
          <Button :class="EDITOR_UI.actionButton" @click="settingsOpen = true">
            <SlidersHorizontal
              :size="15"
              :stroke-width="1.65"
              class="shrink-0"
              aria-hidden="true"
            />
            {{ t(locale, "pageSettings") }}
          </Button>

          <Button :class="EDITOR_UI.actionButton" @click="markdownOpen = true">
            <FileCode2 :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            Markdown
          </Button>

          <Button :class="EDITOR_UI.actionButton" @click="previewOpen = true">
            <Eye :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ t(locale, "editorActionPreview") }}
          </Button>

          <Button
            :class="EDITOR_UI.actionButton"
            :disabled="!title.trim()"
            @click="void save('draft')"
          >
            {{ t(locale, published ? "editorActionWithdraw" : "saveDraft") }}
          </Button>

          <Button
            variant="primary"
            :class="EDITOR_UI.actionButton"
            :disabled="!title.trim()"
            @click="void save('published')"
          >
            {{ t(locale, published ? "editorActionUpdate" : "editorActionPublish") }}
          </Button>
        </fieldset>
      </div>

      <EditorToolbar
        :editor="editor"
        :locale="locale"
        :disabled="busy"
        :selection-tick="selectionTick"
        @open-link="menusRef?.openLinkDialog()"
        @pick-media="(kind, pos) => openMediaPicker(kind, { position: pos })"
      />
    </div>

    <div class="prose-column">
      <div v-if="sessionExpired" class="mb-5">
        <SessionNotice new-tab />
      </div>

      <FeedbackNote v-if="error" tone="error" role="alert" class="mb-5">
        {{ error }}
      </FeedbackNote>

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
        <Button variant="quiet" @click="settingsOpen = true">
          /{{ slug || t(locale, "editorMetaSlug") }}
        </Button>
        <Button variant="quiet" :disabled="busy" @click="openMediaPicker('image')">
          <ImagePlus :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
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
      @pick-inline-image="(pos) => openMediaPicker('image', { position: pos })"
      @pick-inline-audio="(pos) => openMediaPicker('audio', { position: pos })"
      @pick-inline-video="(pos) => openMediaPicker('video', { position: pos })"
    />

    <MediaPickerModal
      :open="mediaPickerOpen"
      :locale="locale"
      :kind="mediaPickerKind"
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
      <fieldset
        class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start"
        :disabled="busy"
        @change="dirty = true"
      >
        <Field :label="t(locale, 'editorMetaSlug')" html-for="page-slug-input">
          <input
            id="page-slug-input"
            class="font-mono"
            autocomplete="off"
            maxlength="120"
            :value="slug"
            :aria-invalid="invalidSlug ? 'true' : undefined"
            @input="
              slug = ($event.target as HTMLInputElement).value.trim().toLowerCase();
              dirty = true;
            "
          >
        </Field>
        <p v-if="invalidSlug" :class="EDITOR_UI.meta" role="status">
          {{ t(locale, RESERVED_PAGE_SLUGS.has(slug) ? "slugReserved" : "slugInvalid") }}
        </p>

        <Checkline id="show-nav" v-model="showInNav" :label="t(locale, 'showInNav')" />

        <Field v-if="showInNav" :label="t(locale, 'navOrder')" html-for="page-nav-order">
          <input
            id="page-nav-order"
            type="number"
            step="1"
            :value="navOrder"
            @input="navOrder = Math.trunc(Number(($event.target as HTMLInputElement).value) || 0)"
          >
        </Field>

        <Checkline
          id="page-comments"
          v-model="allowComments"
          :label="t(locale, 'editorMetaAllowComments')"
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
    />
  </div>
</template>
