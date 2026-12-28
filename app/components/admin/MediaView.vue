<script setup lang="ts">
import { Copy, RefreshCw, Trash2, Upload } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import type { AdminMediaItem } from "#shared/contracts";
import { formatIsoDate, t, tf } from "#shared/i18n/admin";
import {
  Button,
  ConfirmDialog,
  Dialog,
  FeedbackNote,
  FilterTabs,
  Icon,
  SemanticStamp,
} from "~/components/ui";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { copyToClipboard, formatByteSize } from "./format";
import SessionNotice from "./SessionNotice.vue";

type MediaFilter = "all" | "public" | "private";

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();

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
const deleteReturnFocus = ref<HTMLElement | null>(null);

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

function onDragLeave(event: DragEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) {
    dragging.value = false;
  }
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

function openDelete(item: AdminMediaItem, idx: number) {
  deleteReturnFocus.value = null;
  deleteTarget.value = {
    item,
    nextFocusId: filtered.value[idx + 1]?.id ?? filtered.value[idx - 1]?.id ?? null,
  };
}

function closeDelete() {
  if (busy.value) return;
  deleteReturnFocus.value = null;
  deleteTarget.value = null;
}

function resolveDeleteReturnFocus(nextId: string | null): HTMLElement | null {
  if (nextId) {
    const btn = document.querySelector<HTMLElement>(`[data-media-row="${nextId}"] button`);
    if (btn) return btn;
  }
  return document.getElementById("media-upload-btn");
}

async function handleConfirmDelete() {
  if (!deleteTarget.value) return;
  const { item: target, nextFocusId } = deleteTarget.value;
  busy.value = true;
  inUseNotice.value = null;
  try {
    await adminApi.deleteMedia(target.id);
    deleteReturnFocus.value = resolveDeleteReturnFocus(nextFocusId);
    items.value = items.value.filter((item) => item.id !== target.id);
    deleteTarget.value = null;
    toast(t(locale.value, "adminMediaDeleted"), "success");
  } catch (error) {
    deleteReturnFocus.value = null;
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
</script>

<template>
  <section
    aria-labelledby="admin-media-heading"
    :data-dragging="dragging ? '' : undefined"
    class="rounded-[2px] transition-colors duration-180 ease-out data-[dragging]:ring-1 data-[dragging]:ring-ink data-[dragging]:bg-inset/40"
    @dragover.prevent="dragging = true"
    @dragleave="onDragLeave"
    @drop.prevent="onDrop"
  >
    <div class="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-3 mb-6">
      <h1
        id="admin-media-heading"
        class="font-serif font-reading-semibold text-[clamp(26px,5vw+7px,36px)] leading-[1.3] md:leading-[1.25] tracking-normal [html[lang='en']_&]:tracking-[-0.02em] wrap-anywhere text-ink"
      >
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

      <div v-if="uploadError" class="mt-3">
        <FeedbackNote tone="error">{{ uploadError }}</FeedbackNote>
      </div>

      <div
        v-if="outsideFilterUpload"
        class="mt-3 bg-inset border border-hairline rounded-[2px] px-4 py-3.5 grid gap-4 content-start"
      >
        <FeedbackNote tone="info">
          {{
            tf(locale, "adminMediaUploadedOutsideFilter", {
              name: outsideFilterUpload.originalName,
            })
          }}
        </FeedbackNote>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="handleViewOutsideUpload">
            {{ t(locale, "adminMediaViewUploaded") }}
          </Button>
        </div>
      </div>

      <div v-if="inUseNotice" class="mt-3">
        <FeedbackNote tone="warning">{{ inUseNotice }}</FeedbackNote>
      </div>

      <div v-if="loadState === 'error'" class="grid gap-4 content-start py-5">
        <FeedbackNote tone="error">{{ t(locale, "loadFailed") }}</FeedbackNote>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="loadMedia">
            <Icon :icon="RefreshCw" :size="14" />
            {{ t(locale, "retry") }}
          </Button>
        </div>
      </div>

      <p v-else-if="loadState === 'loading'" class="text-metadata py-5">
        {{ t(locale, "loading") }}
      </p>
      <p v-else-if="filtered.length === 0" class="text-metadata py-5">
        {{ t(locale, "adminMediaEmpty") }}
      </p>

      <ul
        v-else
        class="list-none m-0 p-0 mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
      >
        <li
          v-for="(item, idx) in filtered"
          :key="item.id"
          class="flex flex-col border border-hairline rounded-[2px] bg-paper transition-colors duration-180 ease-out min-w-0"
          :data-media-row="item.id"
        >
          <button
            type="button"
            class="group block w-full p-0 border-0 bg-transparent text-start min-w-0"
            @click="previewItem = item"
          >
            <span
              class="block w-full border-b border-hairline bg-inset overflow-hidden group-hover:opacity-90 transition-opacity duration-160 ease-ink"
            >
              <img
                v-if="item.mimeType.startsWith('image/')"
                :src="item.url"
                :alt="item.originalName"
                loading="lazy"
                class="block w-full aspect-[4/3] object-cover"
              >
              <span
                v-else
                class="flex w-full aspect-[4/3] items-center justify-center px-3 font-mono text-[12px] uppercase tracking-wider text-metadata"
              >
                {{ item.mimeType.split("/")[1] || item.mimeType }}
              </span>
            </span>
            <span class="px-3 pt-3 pb-1 flex items-start justify-between gap-2 min-w-0">
              <span
                class="min-w-0 flex-1 font-sans font-ui-semibold text-[14px]/[1.4] text-ink wrap-anywhere group-hover:underline"
              >
                {{ item.originalName }}
              </span>
              <SemanticStamp
                class="shrink-0"
                :tone="item.visibility === 'public' ? 'success' : undefined"
              >
                {{
                  t(locale, item.visibility === "public" ? "adminMediaPublic" : "adminMediaPrivate")
                }}
              </SemanticStamp>
            </span>
          </button>

          <div class="px-3 pb-3 pt-1 flex flex-col gap-2 flex-1 min-w-0">
            <span class="text-[12px]/[1.55] font-sans text-metadata tabular-nums wrap-anywhere">
              {{ mediaDetail(item) }}
            </span>

            <div
              class="mt-auto pt-2 border-t border-hairline flex flex-wrap items-center justify-between gap-1.5"
            >
              <Button @click="handleCopyUrl(item.url)">
                <Icon :icon="Copy" :size="14" />
                {{ t(locale, "adminMediaCopyUrl") }}
              </Button>
              <Button
                variant="icon"
                tone="error"
                :disabled="busy"
                :aria-label="t(locale, 'delete')"
                :title="t(locale, 'delete')"
                @click="openDelete(item, idx)"
              >
                <Icon :icon="Trash2" :size="15" />
              </Button>
            </div>
          </div>
        </li>
      </ul>
    </template>

    <Dialog
      :open="previewItem !== null"
      :title="previewItem?.originalName ?? ''"
      @close="previewItem = null"
    >
      <div v-if="previewItem" class="grid gap-4 content-start">
        <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
          {{ previewItem.mimeType }} · {{ formatByteSize(previewItem.sizeBytes) }}
        </p>
        <img
          v-if="previewItem.mimeType.startsWith('image/')"
          :src="previewItem.url"
          :alt="previewItem.originalName"
          class="max-w-full max-h-[65dvh] w-auto h-auto mx-auto object-contain rounded-[2px]"
        >
        <p v-else class="text-[13px]/[1.65] font-sans text-metadata">
          {{ t(locale, "adminMediaNoPreview") }}
        </p>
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
      :return-focus-to="deleteReturnFocus"
      @close="closeDelete"
      @confirm="handleConfirmDelete"
    />
  </section>
</template>
