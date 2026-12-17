<script setup lang="ts">
import { ExternalLink } from "lucide-vue-next";
import { ref, watch } from "vue";
import type { MediaSummary, PreviewResponse } from "#shared/contracts";
import { type Locale, t } from "#shared/i18n";
import type { TiptapDoc } from "#shared/schema";
import { Dialog, FeedbackNote, LinkButton } from "~/components/ui";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { copyText } from "~/utils/copy";
import { enhanceDiagrams } from "~/utils/diagrams";
import { copyToClipboard } from "~/utils/format";
import { enhanceMediaLightbox } from "~/utils/media-lightbox";
import { enhanceRichBlocks } from "~/utils/rich-blocks";
import { EDITOR_UI } from "./editor-helpers";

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
  sessionExpired: [];
}>();

const loading = ref(false);
const error = ref<string | null>(null);
const preview = ref<PreviewResponse | null>(null);
const bodyRef = ref<HTMLDivElement | null>(null);

function attachEnhancements(root: HTMLDivElement) {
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

  const getLocale = () => props.locale;
  const cleanupRich = enhanceRichBlocks(root);
  const cleanupDiagrams = enhanceDiagrams(root, { getLocale });
  const cleanupLightbox = enhanceMediaLightbox(root, { getLocale });
  return () => {
    cleanupRich?.();
    cleanupDiagrams?.();
    cleanupLightbox();
  };
}

watch(
  () => props.open,
  async (isOpen, _, onCleanup) => {
    preview.value = null;
    if (!isOpen) return;
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
    });
    loading.value = true;
    error.value = null;
    try {
      const res = await adminApi.previewPost({
        title: props.title,
        contentJson: props.contentJson,
      });
      if (cancelled) return;
      if (import.meta.client && res.hasMath) {
        await import("katex/dist/katex.min.css");
      }
      if (!cancelled) preview.value = res;
    } catch (err) {
      if (!cancelled) {
        if (err instanceof AdminApiError && err.status === 401) {
          emit("sessionExpired");
          emit("close");
          return;
        }
        error.value = t(props.locale, "errorGeneric");
      }
    } finally {
      if (!cancelled) {
        loading.value = false;
      }
    }
  },
  { immediate: true },
);

watch(
  [bodyRef, preview],
  ([root, result], _, onCleanup) => {
    if (root && result) onCleanup(attachEnhancements(root));
  },
  { flush: "post" },
);
</script>

<template>
  <Dialog :open="open" :title="t(locale, 'draftPreview')" size="wide" @close="emit('close')">
    <div class="grid gap-4 content-start">
      <p v-if="categoryName" :class="EDITOR_UI.meta">{{ categoryName }}</p>
      <h3
        class="font-serif font-reading-semibold text-[28px] leading-[1.3] md:leading-[1.25] tracking-normal mb-3 [overflow-wrap:anywhere]"
      >
        {{ title.trim() || t(locale, "untitled") }}
      </h3>
      <p v-if="excerpt.trim()" :class="EDITOR_UI.meta">{{ excerpt }}</p>
      <figure v-if="cover" class="m-0 mb-[22px] md:mb-7">
        <img
          :src="cover.url"
          :alt="cover.originalName"
          :width="cover.width ?? undefined"
          :height="cover.height ?? undefined"
          class="block w-full h-auto max-h-[min(44dvh,320px)] md:max-h-[min(62dvh,520px)] object-cover rounded-[2px]"
        >
      </figure>

      <p v-if="loading" :class="EDITOR_UI.meta">{{ t(locale, "loading") }}</p>
      <FeedbackNote v-else-if="error" tone="error" role="alert">
        {{ error }}
      </FeedbackNote>
      <template v-else-if="preview">
        <!-- eslint-disable-next-line vue/no-v-html -->
        <div ref="bodyRef" class="penria-prose" v-html="preview.html" />
      </template>

      <div v-if="liveSlug" class="flex flex-wrap items-center gap-2">
        <LinkButton
          :href="`${isPage ? '' : '/posts'}/${encodeURIComponent(liveSlug)}`"
          external
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
          {{ t(locale, "editorViewPublished") }}
        </LinkButton>
      </div>
    </div>
  </Dialog>
</template>
