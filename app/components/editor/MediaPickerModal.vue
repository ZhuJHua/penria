<script setup lang="ts">
import { Film, Image as ImageIcon, Music, Search, Upload } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { type Locale, t } from "#shared/i18n";
import { AdminApiError, type AdminMediaItem, adminApi, type MediaSummary } from "~/utils/admin-api";
import EditorDialog from "./EditorDialog.vue";
import {
  ALLOWED_AUDIO_MIME,
  ALLOWED_IMAGE_MIME,
  ALLOWED_VIDEO_MIME,
  AUDIO_ACCEPT,
  formatByteSize,
  IMAGE_ACCEPT,
  VIDEO_ACCEPT,
} from "./editor-helpers";

const props = defineProps<{
  open: boolean;
  locale: Locale;
  kind: "image" | "audio" | "video";
}>();

const emit = defineEmits<{
  close: [];
  select: [media: MediaSummary];
  sessionExpired: [];
}>();

const items = ref<AdminMediaItem[]>([]);
const loading = ref(false);
const uploading = ref(false);
const error = ref<string | null>(null);
const query = ref("");
const dragOver = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);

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

async function loadMedia() {
  loading.value = true;
  error.value = null;
  try {
    const res = await adminApi.listMedia();
    items.value = res.media;
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      emit("sessionExpired");
      emit("close");
      return;
    }
    error.value = t(props.locale, "loadFailed");
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      query.value = "";
      error.value = null;
      void loadMedia();
    }
  },
);

async function uploadFile(file: File | undefined) {
  if (!file || uploading.value) return;
  if (!isAllowedMime(file.type)) {
    error.value = isZh.value
      ? `不支持的文件格式：${file.type || file.name}`
      : `Unsupported file type: ${file.type || file.name}`;
    return;
  }
  uploading.value = true;
  error.value = null;
  try {
    const uploaded = await adminApi.uploadMedia(file);
    items.value = [uploaded, ...items.value.filter((m) => m.id !== uploaded.id)];
    emit("select", {
      id: uploaded.id,
      url: uploaded.url,
      originalName: uploaded.originalName,
      mimeType: uploaded.mimeType,
      width: uploaded.width,
      height: uploaded.height,
    });
    emit("close");
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      emit("sessionExpired");
      emit("close");
      return;
    }
    error.value = t(props.locale, "errorGeneric");
  } finally {
    uploading.value = false;
  }
}

function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  void uploadFile(file);
}

function handleDrop(event: DragEvent) {
  dragOver.value = false;
  const file = event.dataTransfer?.files?.[0];
  void uploadFile(file);
}

function chooseItem(item: AdminMediaItem) {
  emit("select", {
    id: item.id,
    url: item.url,
    originalName: item.originalName,
    mimeType: item.mimeType,
    width: item.width,
    height: item.height,
  });
  emit("close");
}
</script>

<template>
  <EditorDialog
    :open="open"
    :title="modalTitle"
    :locale="locale"
    :dismissible="!uploading"
    @close="!uploading && emit('close')"
  >
    <div class="form-stack">
      <section
        :aria-label="t(locale, 'adminMediaUploadLabel')"
        class="cover-drop media-picker-drop"
        :data-over="dragOver ? '' : undefined"
        @dragover.prevent="dragOver = true"
        @dragleave="dragOver = false"
        @drop.prevent="handleDrop"
      >
        <div class="od-cluster">
          <button
            type="button"
            class="button primary"
            :disabled="uploading"
            @click="fileInputRef?.click()"
          >
            <Upload :size="15" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
            {{ uploading ? t(locale, "saving") : t(locale, "adminMediaUploadLabel") }}
          </button>
          <span class="meta">
            {{ isZh ? "或将文件拖拽到此处上传" : "Or drop a file here to upload" }}
          </span>
        </div>
        <input
          ref="fileInputRef"
          type="file"
          hidden
          :accept="acceptAttr"
          :disabled="uploading"
          @change="handleFileChange"
        >
      </section>

      <p v-if="error" class="feedback-note" data-tone="error" role="alert">{{ error }}</p>

      <div class="field">
        <label for="media-picker-search">
          <Search :size="14" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
          {{ t(locale, "editorMetaCoverChoose") }}
        </label>
        <input
          id="media-picker-search"
          v-model="query"
          type="search"
          :placeholder="isZh ? '按文件名筛选…' : 'Filter by filename…'"
        >
      </div>

      <p v-if="loading" class="meta">{{ t(locale, "loading") }}</p>
      <p v-else-if="filteredItems.length === 0" class="empty">
        {{ t(locale, "adminMediaEmpty") }}
      </p>

      <div v-else-if="kind === 'image'" class="media-picker-grid">
        <button
          v-for="item in filteredItems"
          :key="item.id"
          type="button"
          class="media-picker-card"
          @click="chooseItem(item)"
        >
          <img :src="item.url" :alt="item.originalName" loading="lazy">
          <span class="media-picker-name">{{ item.originalName }}</span>
        </button>
      </div>

      <ul v-else class="desk-list media-picker-list">
        <li v-for="item in filteredItems" :key="item.id">
          <button type="button" class="media-picker-row" @click="chooseItem(item)">
            <Music
              v-if="kind === 'audio'"
              :size="16"
              :stroke-width="1.65"
              class="od-icon"
              aria-hidden="true"
            />
            <Film
              v-else-if="kind === 'video'"
              :size="16"
              :stroke-width="1.65"
              class="od-icon"
              aria-hidden="true"
            />
            <ImageIcon v-else :size="16" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
            <span class="media-picker-row-name">{{ item.originalName }}</span>
            <span class="meta">{{ formatByteSize(item.sizeBytes) }}</span>
          </button>
        </li>
      </ul>
    </div>
  </EditorDialog>
</template>

<style scoped>
.media-picker-drop {
  border-radius: 2px;
}

.media-picker-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 10px;
  max-block-size: 320px;
  overflow-y: auto;
}

.media-picker-card {
  display: grid;
  gap: 6px;
  padding: 6px;
  border: 1px solid var(--hairline);
  border-radius: 2px;
  background: var(--paper);
  text-align: start;
  transition: background-color var(--ink-fast) var(--ink-ease);
}

.media-picker-card:hover {
  background: var(--inset);
}

.media-picker-card img {
  display: block;
  inline-size: 100%;
  block-size: 84px;
  object-fit: cover;
  border-radius: 2px;
}

.media-picker-name {
  font-size: 12px;
  color: var(--secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.media-picker-list {
  max-block-size: 320px;
  overflow-y: auto;
  border-block-start: 1px solid var(--hairline);
}

.media-picker-row {
  display: flex;
  align-items: center;
  gap: 10px;
  inline-size: 100%;
  padding: 10px 6px;
  border: 0;
  border-block-end: 1px solid var(--hairline);
  text-align: start;
}

.media-picker-row:hover {
  background: var(--inset);
}

.media-picker-row-name {
  flex: 1 1 0;
  min-inline-size: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
}
</style>
