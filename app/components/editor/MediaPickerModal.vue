<script setup lang="ts">
import { Film, Image as ImageIcon, Music, Search } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import type { AdminMediaItem, MediaSummary } from "#shared/contracts";
import { type Locale, t } from "#shared/i18n/admin";
import { Button, Dialog, FeedbackNote, Field, FilePicker, SearchInput } from "~/components/ui";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import {
  ALLOWED_AUDIO_MIME,
  ALLOWED_IMAGE_MIME,
  ALLOWED_VIDEO_MIME,
  AUDIO_ACCEPT,
  formatByteSize,
  IMAGE_ACCEPT,
  VIDEO_ACCEPT,
} from "~/utils/format";
import { EDITOR_UI } from "./editor-helpers";

const props = withDefaults(
  defineProps<{
    open: boolean;
    locale: Locale;
    kind: "image" | "audio" | "video";
    session?: number;
  }>(),
  {
    session: 0,
  },
);

const emit = defineEmits<{
  close: [];
  select: [media: MediaSummary];
  sessionExpired: [];
}>();

const items = ref<AdminMediaItem[]>([]);
const loading = ref(false);
const uploading = ref(false);
const loadError = ref<string | null>(null);
const uploadError = ref<string | null>(null);
const query = ref("");
const dragOver = ref(false);
let activeSession = 0;

const isZh = computed(() => props.locale === "zh-CN");

const acceptAttr = computed(() => {
  if (props.kind === "audio") return AUDIO_ACCEPT;
  if (props.kind === "video") return VIDEO_ACCEPT;
  return IMAGE_ACCEPT;
});

const modalTitle = computed(() => {
  if (props.kind === "audio") return t(props.locale, "editorToolAudio");
  if (props.kind === "video") return t(props.locale, "editorToolVideo");
  return t(props.locale, "editorToolImage");
});

const filteredItems = computed(() => {
  const prefix = `${props.kind}/`;
  const q = query.value.trim().toLowerCase();
  return items.value.filter((item) => {
    if (!item.mimeType.startsWith(prefix)) return false;
    if (!q) return true;
    return item.originalName.toLowerCase().includes(q);
  });
});

function isAllowedMime(mime: string): boolean {
  if (props.kind === "audio") return ALLOWED_AUDIO_MIME.has(mime);
  if (props.kind === "video") return ALLOWED_VIDEO_MIME.has(mime);
  return ALLOWED_IMAGE_MIME.has(mime);
}

async function loadMedia(sid: number) {
  loading.value = true;
  loadError.value = null;
  try {
    const res = await adminApi.listMedia();
    if (sid !== activeSession) return;
    items.value = res.media;
  } catch (err) {
    if (sid !== activeSession) return;
    if (err instanceof AdminApiError && err.status === 401) {
      emit("sessionExpired");
      emit("close");
      return;
    }
    items.value = [];
    loadError.value = t(props.locale, "loadFailed");
  } finally {
    if (sid === activeSession) loading.value = false;
  }
}

watch(
  () => [props.open, props.session] as const,
  ([isOpen]) => {
    activeSession += 1;
    dragOver.value = false;
    if (isOpen) {
      query.value = "";
      loadError.value = null;
      uploadError.value = null;
      void loadMedia(activeSession);
    }
  },
);

async function uploadFile(file: File | undefined) {
  if (!file || uploading.value) return;
  if (!isAllowedMime(file.type)) {
    uploadError.value = isZh.value
      ? `不支持的文件格式：${file.type || file.name}`
      : `Unsupported file type: ${file.type || file.name}`;
    return;
  }
  const sid = activeSession;
  uploading.value = true;
  uploadError.value = null;
  try {
    const uploaded = await adminApi.uploadMedia(file);
    if (sid !== activeSession) return;
    items.value = [uploaded, ...items.value.filter((m) => m.id !== uploaded.id)];
    emit("select", {
      id: uploaded.id,
      url: uploaded.url,
      originalName: uploaded.originalName,
      mimeType: uploaded.mimeType,
      width: uploaded.width,
      height: uploaded.height,
    });
  } catch (err) {
    if (sid !== activeSession) return;
    if (err instanceof AdminApiError && err.status === 401) {
      emit("sessionExpired");
      emit("close");
      return;
    }
    uploadError.value = t(props.locale, "errorGeneric");
  } finally {
    if (sid === activeSession) uploading.value = false;
  }
}

function handleDragLeave(event: DragEvent) {
  const target = event.currentTarget as HTMLElement | null;
  if (target && event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) {
    return;
  }
  dragOver.value = false;
}

function handleDrop(event: DragEvent) {
  dragOver.value = false;
  if (uploading.value) return;
  const file = event.dataTransfer?.files?.[0];
  void uploadFile(file);
}

function chooseItem(item: AdminMediaItem) {
  if (uploading.value) return;
  emit("select", {
    id: item.id,
    url: item.url,
    originalName: item.originalName,
    mimeType: item.mimeType,
    width: item.width,
    height: item.height,
  });
}
</script>

<template>
  <Dialog
    :open="open"
    :title="modalTitle"
    :dismissible="!uploading"
    @close="!uploading && emit('close')"
  >
    <div class="grid gap-4 content-start">
      <section
        :aria-label="t(locale, 'adminMediaUploadLabel')"
        class="px-3 py-2.5 border border-dashed border-secondary rounded-control data-[over]:bg-inset"
        :data-over="dragOver ? '' : undefined"
        @dragover.prevent="dragOver = true"
        @dragleave="handleDragLeave"
        @drop.prevent="handleDrop"
      >
        <div class="flex flex-wrap items-center gap-2">
          <FilePicker
            id="media-picker-file"
            name="mediaFile"
            variant="primary"
            :accept="acceptAttr"
            :disabled="uploading"
            :label="uploading ? t(locale, 'saving') : t(locale, 'adminMediaUploadLabel')"
            @select="void uploadFile($event[0])"
          />
          <span :class="EDITOR_UI.meta">
            {{ isZh ? "或将文件拖拽到此处上传" : "Or drop a file here to upload" }}
          </span>
        </div>
      </section>

      <FeedbackNote v-if="uploadError" tone="error" role="alert">
        {{ uploadError }}
      </FeedbackNote>

      <Field html-for="media-picker-search">
        <template #label>
          <Search :size="14" class="shrink-0" aria-hidden="true" />
          {{ t(locale, "editorMetaCoverChoose") }}
        </template>
        <SearchInput
          id="media-picker-search"
          v-model="query"
          :disabled="uploading"
          :placeholder="isZh ? '按文件名筛选…' : 'Filter by filename…'"
        />
      </Field>

      <p v-if="loading" :class="EDITOR_UI.meta">{{ t(locale, "loading") }}</p>
      <div v-else-if="loadError" class="grid gap-2 justify-items-start">
        <FeedbackNote tone="error" role="alert">
          {{ loadError }}
        </FeedbackNote>
        <Button :disabled="uploading" @click="void loadMedia(activeSession)">
          {{ t(locale, "retry") }}
        </Button>
      </div>
      <p v-else-if="filteredItems.length === 0" class="text-metadata py-5">
        {{ t(locale, "adminMediaEmpty") }}
      </p>

      <div
        v-else-if="kind === 'image'"
        class="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2.5 max-h-[320px] overflow-y-auto"
      >
        <Button
          v-for="item in filteredItems"
          :key="item.id"
          :disabled="uploading"
          class="grid gap-1.5 h-auto min-h-0 p-1.5 justify-items-stretch text-start font-ui-regular tracking-normal disabled:opacity-50"
          @click="chooseItem(item)"
        >
          <img
            :src="item.url"
            :alt="item.originalName"
            loading="lazy"
            class="block w-full h-[84px] object-cover rounded-control"
          >
          <span class="text-[12px] text-secondary truncate">{{ item.originalName }}</span>
        </Button>
      </div>

      <ul v-else class="list-none m-0 p-0 max-h-[320px] overflow-y-auto border-t border-hairline">
        <li v-for="item in filteredItems" :key="item.id">
          <Button
            variant="quiet"
            :disabled="uploading"
            class="flex items-center justify-start gap-2.5 w-full min-h-0 px-1.5 py-2.5 border-0 border-b border-hairline rounded-none text-ink font-ui-regular tracking-normal text-start hover:not-disabled:no-underline hover:not-disabled:bg-inset disabled:opacity-50"
            @click="chooseItem(item)"
          >
            <Music v-if="kind === 'audio'" :size="16" class="shrink-0" aria-hidden="true" />
            <Film v-else-if="kind === 'video'" :size="16" class="shrink-0" aria-hidden="true" />
            <ImageIcon v-else :size="16" class="shrink-0" aria-hidden="true" />
            <span class="flex-1 min-w-0 truncate text-[14px]">{{ item.originalName }}</span>
            <span :class="EDITOR_UI.meta">{{ formatByteSize(item.sizeBytes) }}</span>
          </Button>
        </li>
      </ul>
    </div>
  </Dialog>
</template>
