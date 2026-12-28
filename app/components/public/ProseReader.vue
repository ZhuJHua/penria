<script setup lang="ts">
import "~/assets/css/prose.css";
import { ChevronDown } from "@lucide/vue";
import { type Locale, t } from "#shared/i18n";
import type { TocItem } from "#shared/schema";
import PublicColumns from "~/components/public/PublicColumns.vue";
import TocContents from "~/components/public/TocContents.vue";
import { cancelCopyFeedback, copyText } from "~/utils/copy";
import { enhanceDiagrams } from "~/utils/diagrams";
import { enhanceMediaLightbox } from "~/utils/media-lightbox";
import { isPageTransitionActive, whenPageTransitionIdle } from "~/utils/post-morph";
import { enhanceRichBlocks, revealHashTarget } from "~/utils/rich-blocks";

const props = defineProps<{
  contentHtml: string;
  toc: readonly TocItem[];
  locale: Locale;
  proseLang: Locale;
  hasMermaid?: boolean;
}>();

const route = useRoute();
const router = useRouter();

const rootRef = ref<HTMLElement | null>(null);
const centerRef = ref<HTMLElement | null>(null);
const proseRef = ref<HTMLElement | null>(null);
const mobileTocRef = ref<HTMLDetailsElement | null>(null);
const mobileTocSummaryRef = ref<HTMLElement | null>(null);

const readingProgress = ref(0);
const activeHeadingId = ref<string | undefined>(props.toc[0]?.id);

const hasToc = computed(() => props.toc.length > 0);
const tocTitle = computed(() => t(props.locale, "tocTitle"));
const activeHeadingText = computed(() => {
  const id = activeHeadingId.value;
  if (!id) return "";
  const item = props.toc.find((entry) => entry.id === id);
  return item ? item.text || t(props.locale, "tocUntitledSection") : "";
});

function safeDecodeHash(hash: string): string {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return "";
  }
}

let disposeRichBlocks: (() => void) | undefined;
let disposeDiagrams: (() => void) | undefined;
let disposeLightbox: (() => void) | undefined;
let resizeObserver: ResizeObserver | null = null;
let cachedHeadings: HTMLElement[] = [];
let lastTocBarHeight = "";
let rafId = 0;
let suppressHashWatch = false;
let mountToken = 0;
let unmounted = false;

function revealInScroller(scroller: HTMLElement | null | undefined, id: string) {
  if (!scroller || scroller.clientHeight === 0) return;
  const active = [...scroller.querySelectorAll<HTMLAnchorElement>("a[href^='#']")].find(
    (link) => safeDecodeHash(link.getAttribute("href") ?? "") === id,
  );
  if (!active) return;
  const scrollerRect = scroller.getBoundingClientRect();
  const activeRect = active.getBoundingClientRect();
  const pad = 24;
  if (activeRect.top < scrollerRect.top + pad) {
    scroller.scrollTop -= scrollerRect.top + pad - activeRect.top;
  } else if (activeRect.bottom > scrollerRect.bottom - pad) {
    scroller.scrollTop += activeRect.bottom - (scrollerRect.bottom - pad);
  }
}

function updateMetrics() {
  const prose = proseRef.value;
  if (!prose) return;

  const proseRect = prose.getBoundingClientRect();
  const end = proseRect.bottom + window.scrollY - window.innerHeight;
  readingProgress.value = end <= 0 ? 0 : Math.min(1, Math.max(0, window.scrollY / end));

  const tocHeight = mobileTocSummaryRef.value?.getBoundingClientRect().height ?? 0;
  const nextTocBarHeight = `${tocHeight}px`;
  if (nextTocBarHeight !== lastTocBarHeight) {
    lastTocBarHeight = nextTocBarHeight;
    document.documentElement.style.setProperty("--toc-bar-height", nextTocBarHeight);
  }

  const top = tocHeight + 24;
  const headings = cachedHeadings.filter((h) => h.getClientRects().length > 0);
  const atBottom =
    headings.length > 0 &&
    window.scrollY > 0 &&
    (proseRect.bottom <= window.innerHeight + 4 ||
      window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24);
  const nextActive = atBottom
    ? headings[headings.length - 1]?.id
    : (headings.findLast((h) => h.getBoundingClientRect().top <= top) ?? headings[0])?.id;
  if (nextActive !== activeHeadingId.value) {
    activeHeadingId.value = nextActive;
    if (nextActive) {
      revealInScroller(
        rootRef.value?.querySelector<HTMLElement>("[data-sidebar-toc-scroll]"),
        nextActive,
      );
    }
  }
}

function scheduleUpdate() {
  if (rafId) return;
  rafId = window.requestAnimationFrame(() => {
    rafId = 0;
    updateMetrics();
  });
}

function scrollToTarget(target: HTMLElement, smooth: boolean, focus = true) {
  if (focus) {
    if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({
    block: "start",
    behavior: !smooth || reduceMotion ? "instant" : "smooth",
  });
  scheduleUpdate();
}

function revealAndScrollHash(hash: string, smooth: boolean, focus = true) {
  const prose = proseRef.value;
  if (!prose || hash.length <= 1) return;
  const id = safeDecodeHash(hash);
  if (!id) return;
  const target = revealHashTarget(prose, id);
  if (!target) return;
  requestAnimationFrame(() => scrollToTarget(target, smooth, focus));
}

function onMobileTocToggle() {
  const details = mobileTocRef.value;
  const id = activeHeadingId.value;
  if (!details?.open || !id) return;
  requestAnimationFrame(() => {
    revealInScroller(details.querySelector<HTMLElement>(".toc-links"), id);
  });
}

function onDocumentKeyDown(event: KeyboardEvent) {
  if (event.key !== "Escape" || !mobileTocRef.value?.open) return;
  mobileTocRef.value.open = false;
  mobileTocSummaryRef.value?.focus({ preventScroll: true });
}

function onDocumentClick(event: MouseEvent) {
  const details = mobileTocRef.value;
  if (!details?.open || !(event.target instanceof Node)) return;
  if (!details.contains(event.target)) {
    details.open = false;
  }
}

function onHashChange() {
  if (suppressHashWatch) return;
  revealAndScrollHash(window.location.hash, true, true);
}

function syncProseLabels() {
  const prose = proseRef.value;
  if (!prose) return;
  const permalink = t(props.locale, "permalink");
  const copyCodeLabel = t(props.locale, "copyCode");
  const codeFallbackLabel = t(props.locale, "codeFallbackLabel");
  const audioSpeed = t(props.locale, "audioSpeed");
  const diagramSource = t(props.locale, "diagramSource");
  const diagramView = t(props.locale, "diagramView");
  const diagramExpand = t(props.locale, "diagramExpand");
  for (const anchor of prose.querySelectorAll(".heading-anchor")) {
    anchor.setAttribute("aria-label", permalink);
  }
  for (const el of prose.querySelectorAll<HTMLElement>("[data-code-fallback]")) {
    el.textContent = codeFallbackLabel;
  }
  for (const button of prose.querySelectorAll<HTMLElement>("[data-copy-code]")) {
    cancelCopyFeedback(button);
    button.textContent = copyCodeLabel;
    delete button.dataset.label;
  }
  for (const button of prose.querySelectorAll<HTMLElement>("[data-audio-rate]")) {
    button.setAttribute("aria-label", audioSpeed);
  }
  for (const button of prose.querySelectorAll<HTMLElement>("[data-diagram-toggle]")) {
    button.textContent = button.dataset.showingSource === "true" ? diagramView : diagramSource;
  }
  for (const button of prose.querySelectorAll<HTMLElement>("[data-diagram-expand]")) {
    button.textContent = diagramExpand;
  }
  for (const diagram of prose.querySelectorAll<HTMLElement>('.diagram[role="button"]')) {
    diagram.setAttribute("aria-label", diagramExpand);
  }
}

function mountProseEnhancements() {
  disposeRichBlocks?.();
  disposeDiagrams?.();
  disposeLightbox?.();
  disposeRichBlocks = undefined;
  disposeDiagrams = undefined;
  disposeLightbox = undefined;

  const prose = proseRef.value;
  if (!prose) {
    cachedHeadings = [];
    return;
  }

  cachedHeadings = [...prose.querySelectorAll<HTMLElement>(":is(h2,h3,h4)[id]")];

  if (props.hasMermaid) {
    document.body.dataset.diagramSource = t(props.locale, "diagramSource");
    document.body.dataset.diagramView = t(props.locale, "diagramView");
    document.body.dataset.diagramExpand = t(props.locale, "diagramExpand");
  }

  const getLocale = () => props.locale;
  disposeDiagrams = enhanceDiagrams(prose, { getLocale });
  disposeRichBlocks = enhanceRichBlocks(prose, { getLocale });
  disposeLightbox = enhanceMediaLightbox(prose, { getLocale });
  syncProseLabels();

  if (window.location.hash.length > 1) {
    revealAndScrollHash(window.location.hash, true, false);
  }

  updateMetrics();
}

async function onRootClick(event: MouseEvent) {
  if (!(event.target instanceof Element)) return;
  const prose = proseRef.value;
  if (!prose) return;

  const copyBtn = event.target.closest<HTMLElement>("[data-article] [data-copy-code]");
  if (copyBtn) {
    const code = copyBtn.closest("[data-code-block]")?.querySelector("pre");
    if (code) void copyText(copyBtn, code.textContent ?? "");
    return;
  }

  const link = event.target.closest<HTMLAnchorElement>(
    ".toc-links a, .heading-anchor, [data-article] a[href^='#']",
  );
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const id = safeDecodeHash(link.hash);
  if (!id) return;

  const target = revealHashTarget(prose, id);
  if (!target) return;

  event.preventDefault();
  if (mobileTocRef.value) mobileTocRef.value.open = false;

  const nextHash = `#${id}`;
  if (safeDecodeHash(route.hash) !== id) {
    suppressHashWatch = true;
    try {
      await router.push({ path: route.path, query: route.query, hash: nextHash });
    } finally {
      suppressHashWatch = false;
    }
  }
  scrollToTarget(target, true, true);
}

function attachResizeObserver() {
  if (resizeObserver || unmounted) return;
  resizeObserver = new ResizeObserver(scheduleUpdate);
  if (proseRef.value) resizeObserver.observe(proseRef.value);
  if (centerRef.value) resizeObserver.observe(centerRef.value);
  if (mobileTocSummaryRef.value) resizeObserver.observe(mobileTocSummaryRef.value);
}

function scheduleProseSetup() {
  const token = ++mountToken;
  const run = () => {
    if (unmounted || token !== mountToken) return;
    mountProseEnhancements();
    attachResizeObserver();
  };
  if (isPageTransitionActive()) {
    void whenPageTransitionIdle().then(run);
  } else {
    run();
  }
}

onMounted(() => {
  scheduleProseSetup();
  rootRef.value?.addEventListener("click", onRootClick);
  document.addEventListener("keydown", onDocumentKeyDown);
  document.addEventListener("click", onDocumentClick);
  window.addEventListener("hashchange", onHashChange);
  window.addEventListener("scroll", scheduleUpdate, { passive: true });
  window.addEventListener("resize", scheduleUpdate);
});

watch(
  () => props.toc,
  (nextToc) => {
    activeHeadingId.value = nextToc[0]?.id;
    readingProgress.value = 0;
  },
);

watch(
  () => props.contentHtml,
  async () => {
    await nextTick();
    scheduleProseSetup();
  },
);

watch(
  () => route.hash,
  (nextHash) => {
    if (!import.meta.client || suppressHashWatch || !nextHash) return;
    revealAndScrollHash(nextHash, true, true);
  },
);

watch(
  () => props.locale,
  () => {
    if (!import.meta.client) return;
    if (props.hasMermaid) {
      document.body.dataset.diagramSource = t(props.locale, "diagramSource");
      document.body.dataset.diagramView = t(props.locale, "diagramView");
      document.body.dataset.diagramExpand = t(props.locale, "diagramExpand");
    }
    syncProseLabels();
  },
);

onBeforeUnmount(() => {
  unmounted = true;
  mountToken++;
  cachedHeadings = [];
  disposeRichBlocks?.();
  disposeDiagrams?.();
  disposeLightbox?.();
  resizeObserver?.disconnect();
  resizeObserver = null;
  if (rafId) window.cancelAnimationFrame(rafId);
  if (import.meta.client) {
    rootRef.value?.removeEventListener("click", onRootClick);
    document.removeEventListener("keydown", onDocumentKeyDown);
    document.removeEventListener("click", onDocumentClick);
    window.removeEventListener("hashchange", onHashChange);
    window.removeEventListener("scroll", scheduleUpdate);
    window.removeEventListener("resize", scheduleUpdate);
    if (lastTocBarHeight !== "" && lastTocBarHeight !== "0px") {
      document.documentElement.style.setProperty("--toc-bar-height", "0px");
    }
    lastTocBarHeight = "";
  }
});
</script>

<template>
  <div ref="rootRef">
    <div
      class="reader-progress pointer-events-none fixed inset-x-0 top-0 z-(--z-header) h-[1.5px]"
      aria-hidden="true"
      :style="{ '--reading-progress': String(readingProgress) }"
    >
      <span
        class="block h-full origin-left bg-ink [transform:scaleX(var(--reading-progress,0))] transition-[transform,background-color] duration-160 ease-ink"
      />
    </div>
    <PublicColumns :has-toc="hasToc">
      <article ref="centerRef" class="min-w-0">
        <slot name="before-toc" />
        <details
          v-if="hasToc"
          ref="mobileTocRef"
          class="toc-inline group sticky top-(--header-height) z-(--z-sticky) mb-6 block border-y border-hairline bg-paper font-sans font-ui-regular text-[14px] leading-[1.55] transition-shadow duration-160 ease-ink open:shadow-[0_12px_24px_-12px_rgb(25_25_23/20%)] dark:open:shadow-[0_14px_28px_-10px_rgb(0_0_0/65%)] lg:hidden"
          @toggle="onMobileTocToggle"
        >
          <summary
            ref="mobileTocSummaryRef"
            class="flex min-h-10 list-none items-center gap-2 font-ui-medium md:min-h-11 [&::-webkit-details-marker]:hidden"
          >
            <span class="shrink-0">{{ tocTitle }}</span>
            <span
              v-if="activeHeadingText"
              class="min-w-0 truncate font-ui-regular text-[13px] text-metadata group-open:hidden"
            >
              · {{ activeHeadingText }}
            </span>
            <ChevronDown
              :size="16"
              class="ml-auto size-4 shrink-0 transition-transform duration-160 ease-ink group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <TocContents :items="toc" :locale="locale" :active-id="activeHeadingId" inline />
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
      <template v-if="hasToc" #toc>
        <TocContents :items="toc" :locale="locale" :active-id="activeHeadingId" />
      </template>
    </PublicColumns>
  </div>
</template>
