<script setup lang="ts">
import { ChevronDown } from "lucide-vue-next";
import { type Locale, t } from "#shared/i18n";
import type { TocItem } from "#shared/schema";
import TocContents from "~/components/public/TocContents.vue";
import { copyText } from "~/utils/copy";
import { enhanceDiagrams } from "~/utils/diagrams";
import { enhanceRichBlocks, revealHashTarget } from "~/utils/rich-blocks";

const props = defineProps<{
  contentHtml: string;
  toc: readonly TocItem[];
  locale: Locale;
  proseLang: Locale;
  hasMermaid?: boolean;
}>();

const rootRef = ref<HTMLElement | null>(null);
const centerRef = ref<HTMLElement | null>(null);
const proseRef = ref<HTMLElement | null>(null);
const mobileTocRef = ref<HTMLDetailsElement | null>(null);
const mobileTocSummaryRef = ref<HTMLElement | null>(null);

const readingProgress = ref(0);
const activeHeadingId = ref<string | undefined>(undefined);

const hasToc = computed(() => props.toc.length > 0);
const tocTitle = computed(() => t(props.locale, "tocTitle"));

function safeDecodeHash(hash: string): string {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return "";
  }
}

let disposeRichBlocks: (() => void) | undefined;
let disposeDiagrams: (() => void) | undefined;
let resizeObserver: ResizeObserver | null = null;
let rafId = 0;

function updateMetrics() {
  const prose = proseRef.value;
  if (!prose) return;

  const end = prose.getBoundingClientRect().bottom + window.scrollY - window.innerHeight;
  readingProgress.value = end <= 0 ? 1 : Math.min(1, Math.max(0, window.scrollY / end));

  const tocHeight = mobileTocSummaryRef.value?.getBoundingClientRect().height ?? 0;
  document.documentElement.style.setProperty("--toc-bar-height", `${tocHeight}px`);

  const headerHeight = document.getElementById("site-header")?.offsetHeight ?? 0;
  const top = headerHeight + (mobileTocRef.value?.offsetHeight ?? 0) + 24;
  const headings = [...prose.querySelectorAll<HTMLElement>(":is(h2,h3,h4)[id]")];
  activeHeadingId.value = (
    headings.findLast((h) => h.getBoundingClientRect().top <= top) ?? headings[0]
  )?.id;
}

function scheduleUpdate() {
  if (rafId) return;
  rafId = window.requestAnimationFrame(() => {
    rafId = 0;
    updateMetrics();
  });
}

function syncProseLabels() {
  const prose = proseRef.value;
  if (!prose) return;
  const permalink = t(props.locale, "permalink");
  const copyCodeLabel = t(props.locale, "copyCode");
  for (const anchor of prose.querySelectorAll(".heading-anchor")) {
    anchor.setAttribute("aria-label", permalink);
  }
  for (const button of prose.querySelectorAll<HTMLElement>("[data-copy-code]")) {
    button.textContent = copyCodeLabel;
    delete button.dataset.label;
  }
}

function mountProseEnhancements() {
  disposeRichBlocks?.();
  disposeDiagrams?.();
  disposeRichBlocks = undefined;
  disposeDiagrams = undefined;

  const prose = proseRef.value;
  if (!prose) return;

  if (props.hasMermaid) {
    document.body.dataset.diagramSource = t(props.locale, "diagramSource");
    document.body.dataset.diagramView = t(props.locale, "diagramView");
  }

  disposeDiagrams = enhanceDiagrams(prose);
  disposeRichBlocks = enhanceRichBlocks(prose);
  syncProseLabels();

  if (window.location.hash.length > 1) {
    const targetId = safeDecodeHash(window.location.hash);
    if (targetId) revealHashTarget(prose, targetId);
  }

  updateMetrics();
}

function onRootClick(event: MouseEvent) {
  if (!(event.target instanceof Element)) return;
  const prose = proseRef.value;
  if (!prose) return;

  const copyBtn = event.target.closest<HTMLElement>("[data-article] [data-copy-code]");
  if (copyBtn) {
    const code = copyBtn.closest("[data-code-block]")?.querySelector("pre");
    if (code) void copyText(copyBtn, code.textContent ?? "");
    return;
  }

  const link = event.target.closest<HTMLAnchorElement>(".toc-links a, .heading-anchor");
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const id = safeDecodeHash(link.hash);
  if (!id) return;

  const headings = [...prose.querySelectorAll<HTMLElement>(":is(h2,h3,h4)[id]")];
  const heading = revealHashTarget(prose, id) ?? headings.find((h) => h.id === id);
  if (!heading) return;

  event.preventDefault();
  if (mobileTocRef.value) mobileTocRef.value.open = false;
  if (window.location.hash !== link.hash) window.history.pushState(null, "", link.hash);
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({
    block: "start",
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
  scheduleUpdate();
}

onMounted(() => {
  mountProseEnhancements();
  rootRef.value?.addEventListener("click", onRootClick);
  window.addEventListener("scroll", scheduleUpdate, { passive: true });
  window.addEventListener("resize", scheduleUpdate);

  resizeObserver = new ResizeObserver(scheduleUpdate);
  if (proseRef.value) resizeObserver.observe(proseRef.value);
  if (centerRef.value) resizeObserver.observe(centerRef.value);
  if (mobileTocSummaryRef.value) resizeObserver.observe(mobileTocSummaryRef.value);
});

watch(
  () => props.contentHtml,
  async () => {
    await nextTick();
    mountProseEnhancements();
  },
);

watch(
  () => props.locale,
  () => {
    if (!import.meta.client) return;
    syncProseLabels();
    if (props.hasMermaid) {
      document.body.dataset.diagramSource = t(props.locale, "diagramSource");
      document.body.dataset.diagramView = t(props.locale, "diagramView");
    }
  },
);

onBeforeUnmount(() => {
  disposeRichBlocks?.();
  disposeDiagrams?.();
  resizeObserver?.disconnect();
  if (rafId) window.cancelAnimationFrame(rafId);
  if (import.meta.client) {
    rootRef.value?.removeEventListener("click", onRootClick);
    window.removeEventListener("scroll", scheduleUpdate);
    window.removeEventListener("resize", scheduleUpdate);
    document.documentElement.style.setProperty("--toc-bar-height", "0px");
  }
});
</script>

<template>
  <div ref="rootRef">
    <div
      class="reader-progress"
      aria-hidden="true"
      :style="{ '--reading-progress': String(readingProgress) }"
    >
      <span />
    </div>
    <div :class="['reader-grid prose-column', { 'reader-with-toc': hasToc }]">
      <article ref="centerRef" class="reader-center">
        <slot name="before-toc" />
        <details v-if="hasToc" ref="mobileTocRef" class="toc-inline">
          <summary ref="mobileTocSummaryRef">
            {{ tocTitle }}
            <ChevronDown
              :size="16"
              :stroke-width="1.65"
              class="od-icon toc-chevron"
              aria-hidden="true"
            />
          </summary>
          <TocContents :items="toc" :locale="locale" :active-id="activeHeadingId" />
        </details>
        <div
          ref="proseRef"
          class="penria-prose"
          data-article
          :lang="proseLang"
          v-html="contentHtml"
        />
        <slot name="after-prose" />
      </article>
      <nav v-if="hasToc" class="toc-rail" :aria-label="tocTitle">
        <p>{{ tocTitle }}</p>
        <TocContents :items="toc" :locale="locale" :active-id="activeHeadingId" />
      </nav>
    </div>
  </div>
</template>
