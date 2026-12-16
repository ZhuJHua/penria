<script setup lang="ts">
import { ChevronDown } from "lucide-vue-next";
import { type Locale, t } from "#shared/i18n";
import type { TocItem } from "#shared/schema";
import PublicUtilityDock from "~/components/public/PublicUtilityDock.vue";
import TocContents from "~/components/public/TocContents.vue";
import { useSiteState } from "~/composables/useSiteState";
import { copyText } from "~/utils/copy";
import { enhanceDiagrams } from "~/utils/diagrams";
import { enhanceMediaLightbox } from "~/utils/media-lightbox";
import { enhanceRichBlocks, revealHashTarget } from "~/utils/rich-blocks";

const { theme, cycleTheme, toggleLocale } = useSiteState();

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
let disposeLightbox: (() => void) | undefined;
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
  const diagramSource = t(props.locale, "diagramSource");
  const diagramView = t(props.locale, "diagramView");
  const diagramExpand = t(props.locale, "diagramExpand");
  for (const anchor of prose.querySelectorAll(".heading-anchor")) {
    anchor.setAttribute("aria-label", permalink);
  }
  for (const button of prose.querySelectorAll<HTMLElement>("[data-copy-code]")) {
    button.textContent = copyCodeLabel;
    delete button.dataset.label;
  }
  for (const button of prose.querySelectorAll<HTMLElement>("[data-diagram-toggle]")) {
    button.textContent = button.dataset.showingSource === "true" ? diagramView : diagramSource;
  }
  for (const button of prose.querySelectorAll<HTMLElement>("[data-diagram-expand]")) {
    button.textContent = diagramExpand;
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
  if (!prose) return;

  if (props.hasMermaid) {
    document.body.dataset.diagramSource = t(props.locale, "diagramSource");
    document.body.dataset.diagramView = t(props.locale, "diagramView");
    document.body.dataset.diagramExpand = t(props.locale, "diagramExpand");
  }

  const getLocale = () => props.locale;
  disposeDiagrams = enhanceDiagrams(prose, { getLocale });
  disposeRichBlocks = enhanceRichBlocks(prose);
  disposeLightbox = enhanceMediaLightbox(prose, { getLocale });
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
    if (props.hasMermaid) {
      document.body.dataset.diagramSource = t(props.locale, "diagramSource");
      document.body.dataset.diagramView = t(props.locale, "diagramView");
      document.body.dataset.diagramExpand = t(props.locale, "diagramExpand");
    }
    syncProseLabels();
  },
);

onBeforeUnmount(() => {
  disposeRichBlocks?.();
  disposeDiagrams?.();
  disposeLightbox?.();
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
      class="reader-progress pointer-events-none fixed inset-x-0 top-0 z-40 h-[1.5px]"
      aria-hidden="true"
      :style="{ '--reading-progress': String(readingProgress) }"
    >
      <span
        class="block h-full origin-left bg-ink [transform:scaleX(var(--reading-progress,0))] transition-[transform,background-color] duration-160 ease-ink"
      />
    </div>
    <div
      :class="[
        'mx-auto w-full min-w-0 max-w-(--stream)',
        hasToc &&
          'lg:grid lg:max-w-[calc(var(--stream)+var(--reading-rail)+32px)] lg:grid-cols-[minmax(0,var(--stream))_var(--reading-rail)] lg:items-start lg:gap-8 xl:max-w-[calc(var(--stream)+var(--reading-rail)+40px)] xl:gap-10',
      ]"
    >
      <article
        ref="centerRef"
        :class="[
          'min-w-0 lg:col-start-1',
          hasToc
            ? '[&_:is(h2,h3,h4)[id]]:[scroll-margin-top:calc(var(--header-height)+var(--toc-bar-height,46px)+16px)] lg:[&_:is(h2,h3,h4)[id]]:[scroll-margin-top:calc(var(--header-height)+16px)]'
            : '[&_:is(h2,h3,h4)[id]]:[scroll-margin-top:calc(var(--header-height)+16px)]',
        ]"
      >
        <slot name="before-toc" />
        <details
          v-if="hasToc"
          ref="mobileTocRef"
          class="toc-inline group sticky top-(--header-height) z-20 mb-6 block border-y border-hairline bg-paper font-sans font-ui-regular text-[14px] leading-[1.55] lg:hidden"
        >
          <summary
            ref="mobileTocSummaryRef"
            class="flex min-h-10 list-none items-center gap-2 font-ui-medium md:min-h-11 [&::-webkit-details-marker]:hidden"
          >
            {{ tocTitle }}
            <ChevronDown
              :size="16"
              :stroke-width="1.65"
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
      <nav
        v-if="hasToc"
        class="sticky top-8 hidden max-h-[calc(100dvh-56px)] overflow-auto overscroll-contain py-1 font-sans font-ui-regular text-[13.5px] leading-[1.55] [scrollbar-width:thin] lg:col-start-2 lg:block"
        :aria-label="tocTitle"
      >
        <p class="mb-2 font-ui-medium text-[11.5px] tracking-[0.04em] text-sand-10">
          {{ tocTitle }}
        </p>
        <TocContents :items="toc" :locale="locale" :active-id="activeHeadingId" />
        <div class="mt-5 pt-3">
          <PublicUtilityDock
            :locale="locale"
            :theme="theme"
            :show-search="false"
            @cycle-theme="cycleTheme"
            @toggle-locale="toggleLocale"
          />
        </div>
      </nav>
    </div>
  </div>
</template>
