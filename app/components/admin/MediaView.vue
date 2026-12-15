<script setup lang="ts">
import { Copy, RefreshCw, Trash2, Upload } from "lucide-vue-next";
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { formatIsoDate, t, tf } from "#shared/i18n";
import {
  ActionMenu,
  Button,
  ConfirmDialog,
  Dialog,
  FeedbackNote,
  FilterTabs,
  Icon,
  SemanticStamp,
} from "~/components/ui";
import { useAdminLocale } from "~/composables/useAdminLocale";
import { AdminApiError, type AdminMediaItem, adminApi } from "~/utils/admin-api";
import { copyToClipboard, formatByteSize } from "./format";
import SessionNotice from "./SessionNotice.vue";

type MediaFilter = "all" | "public" | "private";

const { locale, toast } = useAdminLocale();

const filter = ref<MediaFilter>("all");
const items = ref<AdminMediaItem[]>([]);
const loadState = ref<"loading" | "ready" | "error" | "unauthorized">("loading");
const uploading = ref(false);
const dragging = ref(false);
const uploadError = ref<string | null>(null);
const outsideFilterUpload = ref<AdminMediaItem | null>(null);
const inUseNotice = ref<string | null>(null);
const busy = ref(false);
const previewItem = ref<AdminMediaItem | null>(null);
const deleteTarget = ref<{
  item: AdminMediaItem;
  nextFocusId: string | null;
} | null>(null);

const fileInputRef = ref<HTMLInputElement | null>(null);
let mounted = true;

async function loadMedia() {
  if (loadState.value !== "ready") loadState.value = "loading";
  try {
    const res = await adminApi.listMedia();
    if (!mounted) return;
    items.value = res.media;
    loadState.value = "ready";
  } catch (error) {
    if (!mounted) return;
    if (error instanceof AdminApiError && error.status === 401) {
      loadState.value = "unauthorized";
      return;
    }
    loadState.value = "error";
  }
}

onMounted(() => {
  mounted = true;
  void loadMedia();
});

onUnmounted(() => {
  mounted = false;
});

const filtered = computed(() =>
  items.value.filter((item) => filter.value === "all" || item.visibility === filter.value),
);

const filterOptions = computed(() => [
  {
    value: "all" as const,
    label: tf(locale.value, "adminStatusCount", {
      label: t(locale.value, "all"),
      count: items.value.length,
    }),
  },
  {
    value: "public" as const,
    label: tf(locale.value, "adminStatusCount", {
      label: t(locale.value, "adminMediaPublic"),
      count: items.value.filter((i) => i.visibility === "public").length,
    }),
  },
  {
    value: "private" as const,
    label: tf(locale.value, "adminStatusCount", {
      label: t(locale.value, "adminMediaPrivate"),
      count: items.value.filter((i) => i.visibility === "private").length,
    }),
  },
]);

async function handleUpload(file: File | undefined) {
  if (!file) return;
  uploading.value = true;
  uploadError.value = null;
  outsideFilterUpload.value = null;
  inUseNotice.value = null;
  try {
    const uploaded = await adminApi.uploadMedia(file);
    items.value = [uploaded, ...items.value.filter((m) => m.id !== uploaded.id)];
    if (filter.value !== "all" && uploaded.visibility !== filter.value) {
      outsideFilterUpload.value = uploaded;
    }
    toast(t(locale.value, "adminMediaUploaded"), "success");
  } catch (error) {
    if (error instanceof AdminApiError && error.status === 401) {
      loadState.value = "unauthorized";
      return;
    }
    uploadError.value =
      error instanceof AdminApiError ? error.message : t(locale.value, "errorGeneric");
  } finally {
    uploading.value = false;
  }
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  void handleUpload(file);
}

function onDrop(event: DragEvent) {
  dragging.value = false;
  if (uploading.value || loadState.value === "unauthorized") return;
  const file = event.dataTransfer?.files?.[0];
  if (file) void handleUpload(file);
}

async function handleCopyUrl(url: string) {
  const ok = await copyToClipboard(url);
  toast(ok ? t(locale.value, "copied") : t(locale.value, "copyFailed"), ok ? "success" : "warning");
}

async function handleViewOutsideUpload() {
  if (!outsideFilterUpload.value) return;
  const target = outsideFilterUpload.value;
  filter.value = target.visibility;
  outsideFilterUpload.value = null;
  await nextTick();
  document
    .querySelector<HTMLElement>(`[data-media-row="${target.id}"] button`)
    ?.focus({ preventScroll: true });
}

async function handleConfirmDelete() {
  if (!deleteTarget.value) return;
  const target = deleteTarget.value.item;
  busy.value = true;
  inUseNotice.value = null;
  try {
    await adminApi.deleteMedia(target.id);
    items.value = items.value.filter((item) => item.id !== target.id);
    deleteTarget.value = null;
    toast(t(locale.value, "adminMediaDeleted"), "success");
  } catch (error) {
    deleteTarget.value = null;
    if (error instanceof AdminApiError && error.status === 401) {
      loadState.value = "unauthorized";
    } else if (
      error instanceof AdminApiError &&
      (error.status === 409 || error.code === "media_in_use")
    ) {
      inUseNotice.value = `${target.originalName} — ${t(locale.value, "adminMediaInUse")}`;
      toast(t(locale.value, "adminMediaInUse"), "error");
    } else {
      toast(t(locale.value, "errorGeneric"), "error");
    }
  } finally {
    busy.value = false;
  }
}

function mediaDetail(item: AdminMediaItem) {
  const dims = item.width && item.height ? `${item.width}×${item.height}` : null;
  return [item.mimeType, formatByteSize(item.sizeBytes), dims, formatIsoDate(item.createdAt)]
    .filter(Boolean)
    .join(" · ");
}

function returnFocusAfterDelete() {
  const nextId = deleteTarget.value?.nextFocusId;
  if (nextId) {
    const btn = document.querySelector<HTMLElement>(`[data-media-row="${nextId}"] button`);
    if (btn) return btn;
  }
  return document.getElementById("media-upload-btn");
}
</script>

<template>
  <section
    aria-labelledby="admin-media-heading"
    :data-dragging="dragging ? '' : undefined"
    @dragover.prevent="dragging = true"
    @dragleave.self="dragging = false"
    @drop.prevent="onDrop"
  >
    <div class="page-head desk-heading">
      <h1 id="admin-media-heading" class="page-title">
        {{ t(locale, "adminMediaTitle") }}
      </h1>
      <template v-if="loadState !== 'unauthorized'">
        <input
          id="media-file-input"
          ref="fileInputRef"
          type="file"
          hidden
          :disabled="uploading"
          @change="onFileChange"
        >
        <Button
          id="media-upload-btn"
          variant="primary"
          :disabled="uploading"
          @click="fileInputRef?.click()"
        >
          <Icon :icon="Upload" :size="15" />
          {{ uploading ? t(locale, "saving") : t(locale, "adminMediaUploadLabel") }}
        </Button>
      </template>
    </div>

    <SessionNotice v-if="loadState === 'unauthorized'" />

    <template v-else>
      <FilterTabs
        group-id="media-visibility"
        :label="t(locale, 'adminMediaTitle')"
        :model-value="filter"
        :options="filterOptions"
        @update:model-value="
          (next) => {
            filter = next;
            outsideFilterUpload = null;
          }
        "
      />

      <div v-if="uploadError" style="margin-block-start: 12px;">
        <FeedbackNote tone="error">{{ uploadError }}</FeedbackNote>
      </div>

      <div
        v-if="outsideFilterUpload"
        class="surface-inset form-stack"
        style="margin-block-start: 12px;"
      >
        <FeedbackNote tone="info">
          {{
            tf(locale, "adminMediaUploadedOutsideFilter", {
              name: outsideFilterUpload.originalName,
            })
          }}
        </FeedbackNote>
        <div class="od-cluster">
          <Button @click="handleViewOutsideUpload">
            {{ t(locale, "adminMediaViewUploaded") }}
          </Button>
        </div>
      </div>

      <div v-if="inUseNotice" style="margin-block-start: 12px;">
        <FeedbackNote tone="warning">{{ inUseNotice }}</FeedbackNote>
      </div>

      <div v-if="loadState === 'error'" class="form-stack" style="padding-block: 20px;">
        <FeedbackNote tone="error">{{ t(locale, "loadFailed") }}</FeedbackNote>
        <div class="od-cluster">
          <Button @click="loadMedia">
            <Icon :icon="RefreshCw" :size="14" />
            {{ t(locale, "retry") }}
          </Button>
        </div>
      </div>

      <ul v-else class="desk-list desk-panel" style="margin-block-start: 12px;">
        <li v-if="loadState === 'loading'" class="empty">{{ t(locale, "loading") }}</li>
        <li v-else-if="filtered.length === 0" class="empty">{{ t(locale, "adminMediaEmpty") }}</li>
        <li
          v-for="(item, idx) in filtered"
          v-else
          :key="item.id"
          class="desk-row media-row"
          :data-media-row="item.id"
        >
          <div class="od-field">
            <div class="od-cluster media-detail">
              <button type="button" class="quiet admin-note-title" @click="previewItem = item">
                {{ item.originalName }}
              </button>
              <SemanticStamp :tone="item.visibility === 'public' ? 'success' : undefined">
                {{
                  t(locale, item.visibility === "public" ? "adminMediaPublic" : "adminMediaPrivate")
                }}
              </SemanticStamp>
            </div>
            <span class="meta">{{ mediaDetail(item) }}</span>
          </div>

          <div class="desk-row-actions">
            <Button @click="handleCopyUrl(item.url)">
              <Icon :icon="Copy" :size="14" />
              {{ t(locale, "adminMediaCopyUrl") }}
            </Button>
            <ActionMenu
              :label="t(locale, 'moreActions')"
              :disabled="busy"
              :items="[
                {
                  id: 'delete',
                  label: t(locale, 'delete'),
                  icon: Trash2,
                  tone: 'error',
                  onSelect: () => {
                    deleteTarget = {
                      item,
                      nextFocusId: filtered[idx + 1]?.id ?? filtered[idx - 1]?.id ?? null,
                    };
                  },
                },
              ]"
            />
          </div>
        </li>
      </ul>
    </template>

    <Dialog
      :open="previewItem !== null"
      :title="previewItem?.originalName ?? ''"
      @close="previewItem = null"
    >
      <div v-if="previewItem" class="form-stack">
        <p class="meta">{{ previewItem.mimeType }} · {{ formatByteSize(previewItem.sizeBytes) }}</p>
        <img
          v-if="previewItem.mimeType.startsWith('image/')"
          :src="previewItem.url"
          :alt="previewItem.originalName"
          style="max-width: 100%; height: auto;"
        >
        <p v-else class="meta">{{ t(locale, "adminMediaNoPreview") }}</p>
      </div>
    </Dialog>

    <ConfirmDialog
      :open="deleteTarget !== null"
      :title="t(locale, 'adminMediaDeleteTitle')"
      :message="
        tf(locale, 'adminMediaDeleteConfirm', { name: deleteTarget?.item.originalName ?? '' })
      "
      destructive
      :busy="busy"
      :return-focus-to="returnFocusAfterDelete"
      @close="deleteTarget = null"
      @confirm="handleConfirmDelete"
    />
  </section>
</template>
