<script setup lang="ts">
import { ExternalLink } from "lucide-vue-next";
import { nextTick, onBeforeUnmount, ref, watch } from "vue";
import { type Locale, t } from "#shared/i18n";
import type { TiptapDoc } from "#shared/schema";
import { adminApi, type MediaSummary, type PreviewResponse } from "~/utils/admin-api";
import { copyText } from "~/utils/copy";
import { enhanceDiagrams } from "~/utils/diagrams";
import { enhanceRichBlocks } from "~/utils/rich-blocks";
import EditorDialog from "./EditorDialog.vue";
import { copyToClipboard } from "./editor-helpers";

const props = withDefaults(
  defineProps<{
    open: boolean;
    locale: Locale;
    title: string;
    excerpt: string;
    categoryName: string | null;
    cover: MediaSummary | null;
    contentJson: TiptapDoc;
    liveSlug: string | null;
    isPage?: boolean;
  }>(),
  {
    isPage: false,
  },
);

const emit = defineEmits<{
  close: [];
}>();

const loading = ref(false);
const error = ref<string | null>(null);
const preview = ref<PreviewResponse | null>(null);
const bodyRef = ref<HTMLDivElement | null>(null);

let cleanupRich: (() => void) | undefined;
let cleanupDiagrams: (() => void) | undefined;
let fetchToken = 0;

function clearEnhancements() {
  cleanupRich?.();
  cleanupRich = undefined;
  cleanupDiagrams?.();
  cleanupDiagrams = undefined;
}

function attachEnhancements() {
  clearEnhancements();
  const root = bodyRef.value;
  if (!root) return;

  const main = document.getElementById("main");
  if (main) {
    main.dataset.copied = t(props.locale, "copied");
    main.dataset.copyFailed = t(props.locale, "copyFailed");
  }

  for (const button of root.querySelectorAll<HTMLButtonElement>("[data-copy-code]")) {
    button.textContent = t(props.locale, "copyCode");
    button.onclick = () => {
      const codeText = button.closest("figure")?.querySelector("pre")?.textContent ?? "";
      if (document.getElementById("main")) {
        void copyText(button, codeText);
      } else {
        void copyToClipboard(codeText).then((ok) => {
          const prev = button.textContent;
          button.textContent = t(props.locale, ok ? "copied" : "copyFailed");
          setTimeout(() => {
            button.textContent = prev;
          }, 1800);
        });
      }
    };
  }

  cleanupRich = enhanceRichBlocks(root);
  cleanupDiagrams = enhanceDiagrams(root);
}

watch(
  () => props.open,
  async (isOpen) => {
    clearEnhancements();
    if (!isOpen) {
      preview.value = null;
      return;
    }
    const token = ++fetchToken;
    preview.value = null;
    loading.value = true;
    error.value = null;
    try {
      const res = await adminApi.previewPost({
        title: props.title,
        contentJson: props.contentJson,
      });
      if (token !== fetchToken) return;
      if (import.meta.client && res.hasMath) {
        await import("katex/dist/katex.min.css");
      }
      preview.value = res;
      await nextTick();
      if (token === fetchToken && props.open) {
        attachEnhancements();
      }
    } catch {
      if (token === fetchToken) {
        error.value = t(props.locale, "errorGeneric");
      }
    } finally {
      if (token === fetchToken) {
        loading.value = false;
      }
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  clearEnhancements();
});
</script>

<template>
  <EditorDialog
    :open="open"
    :title="t(locale, 'draftPreview')"
    :locale="locale"
    @close="emit('close')"
  >
    <div class="form-stack">
      <p v-if="categoryName" class="meta">{{ categoryName }}</p>
      <h3 class="article-title preview-title">
        {{ title.trim() || t(locale, "untitled") }}
      </h3>
      <p v-if="excerpt.trim()" class="meta">{{ excerpt }}</p>
      <figure v-if="cover" class="article-cover">
        <img
          :src="cover.url"
          :alt="cover.originalName"
          :width="cover.width ?? undefined"
          :height="cover.height ?? undefined"
        >
      </figure>

      <p v-if="loading" class="meta">{{ t(locale, "loading") }}</p>
      <p v-else-if="error" class="feedback-note" data-tone="error" role="alert">
        {{ error }}
      </p>
      <template v-else-if="preview">
        <!-- eslint-disable-next-line vue/no-v-html -->
        <div ref="bodyRef" class="penria-prose" v-html="preview.html" />
      </template>

      <div v-if="liveSlug" class="od-cluster">
        <a
          class="button"
          :href="`${isPage ? '' : '/posts'}/${encodeURIComponent(liveSlug)}`"
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink :size="14" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
          {{ t(locale, "editorViewPublished") }}
        </a>
      </div>
    </div>
  </EditorDialog>
</template>

<style scoped>
.preview-title {
  font-size: 28px;
}
</style>
