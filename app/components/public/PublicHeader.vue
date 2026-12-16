<script setup lang="ts">
import { Monitor, Moon, Search, Settings, Sun } from "lucide-vue-next";
import type { Locale } from "#shared/i18n";
import { t, tf } from "#shared/i18n";
import type { PublicNavigation } from "#shared/lib/site";
import type { ThemePreference } from "#shared/lib/theme";

const props = defineProps<{
  siteTitle: string;
  navigation: PublicNavigation;
  locale: Locale;
  theme: ThemePreference;
}>();

const emit = defineEmits<{
  openSearch: [];
  cycleTheme: [];
  toggleLocale: [];
}>();

const route = useRoute();
const headerRef = ref<HTMLElement | null>(null);
const navRef = ref<HTMLElement | null>(null);
const prefsTriggerRef = ref<HTMLButtonElement | null>(null);
const prefsOpen = ref(false);
const isApple = ref(false);

const navLinks = computed(() => [
  { href: "/", label: t(props.locale, "navArticles") },
  ...(props.navigation.moments ? [{ href: "/moments", label: t(props.locale, "navMoments") }] : []),
  { href: "/archives", label: t(props.locale, "navArchive") },
  { href: "/categories", label: t(props.locale, "navCategories") },
  ...props.navigation.pages.map(({ slug, title }) => ({
    href: `/${slug}`,
    label: title,
  })),
  { href: "/about", label: t(props.locale, "navAbout") },
]);

const activePath = computed(() => {
  const path = route.path.replace(/\/$/, "") || "/";
  if (path.startsWith("/posts/")) return "/";
  if (/^\/(tags|categories)\//.test(path)) return "/categories";
  return path;
});

const themeLabels: Record<ThemePreference, "themeSystem" | "themeLight" | "themeDark"> = {
  system: "themeSystem",
  light: "themeLight",
  dark: "themeDark",
};

const themeAriaLabel = computed(() =>
  tf(props.locale, "themeSwitchAria", {
    current: t(props.locale, themeLabels[props.theme]),
  }),
);

const nextLanguage = computed<Locale>(() => (props.locale === "en" ? "zh-CN" : "en"));
const compactLangLabel = computed(() => (nextLanguage.value === "en" ? "EN" : "中文"));
const nextLangAriaLabel = computed(() =>
  t(nextLanguage.value, nextLanguage.value === "en" ? "localeEn" : "localeZh"),
);

const searchTitle = computed(() => {
  const label = t(props.locale, "searchArticles");
  return `${label} (${isApple.value ? "⌘K" : "Ctrl K"})`;
});

const inkStyle = ref<Record<string, string>>({});
const inkTrackStyle = ref<Record<string, string>>({});
const inkVisible = ref(false);
const inkReady = ref(false);
const isScrollable = ref(false);
const canScrollStart = ref(false);
const canScrollEnd = ref(false);

const navMaskStyle = computed(() => {
  if (canScrollStart.value && canScrollEnd.value) {
    return {
      maskImage:
        "linear-gradient(to right, transparent, #000 20px, #000 calc(100% - 20px), transparent)",
    };
  }
  if (canScrollEnd.value) {
    return {
      maskImage: "linear-gradient(to right, #000 calc(100% - 20px), transparent)",
    };
  }
  if (canScrollStart.value) {
    return {
      maskImage: "linear-gradient(to right, transparent, #000 20px)",
    };
  }
  return undefined;
});

function syncNavOverflow() {
  const nav = navRef.value;
  if (!nav) return;
  const maxScroll = nav.scrollWidth - nav.clientWidth;
  isScrollable.value = maxScroll > 2;
  canScrollStart.value = maxScroll > 2 && nav.scrollLeft > 2;
  canScrollEnd.value = maxScroll > 2 && nav.scrollLeft < maxScroll - 2;
}

function revealActiveNav(smooth: boolean) {
  const nav = navRef.value;
  if (!nav || nav.scrollWidth <= nav.clientWidth + 1) return;
  const selected = nav.querySelector<HTMLElement>(":scope > [aria-current='page']");
  if (!selected) return;
  const navRect = nav.getBoundingClientRect();
  const tabRect = selected.getBoundingClientRect();
  const pad = 20;
  let nextLeft: number | null = null;
  if (tabRect.left < navRect.left + pad) {
    nextLeft = nav.scrollLeft + (tabRect.left - navRect.left) - pad;
  } else if (tabRect.right > navRect.right - pad) {
    nextLeft = nav.scrollLeft + (tabRect.right - navRect.right) + pad;
  }
  if (nextLeft === null) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  nav.scrollTo({
    left: Math.max(0, nextLeft),
    behavior: smooth && !reduced ? "smooth" : "auto",
  });
}

function syncInkIndicator(animate: boolean) {
  const group = navRef.value;
  if (!group) return;
  const selected = group.querySelector<HTMLElement>(":scope > [aria-current='page']");
  if (!selected) {
    inkVisible.value = false;
    inkReady.value = false;
    return;
  }
  const rect = selected.getBoundingClientRect();
  const frame = group.getBoundingClientRect();
  if (!rect.width || !rect.height) {
    inkVisible.value = false;
    inkReady.value = false;
    return;
  }
  const lastLink = group.querySelector<HTMLElement>(":scope > a:last-of-type");
  const trackWidth = lastLink ? Math.ceil(lastLink.offsetLeft + lastLink.offsetWidth) : 0;
  inkTrackStyle.value = trackWidth > 0 ? { width: `${trackWidth}px` } : {};

  const x = rect.left - frame.left + group.scrollLeft - group.clientLeft;
  const y = rect.top - frame.top - group.clientTop + rect.height - 1.5;
  const transform = `translate3d(${x}px, ${y}px, 0) scale(${rect.width}, 1.5)`;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const snap = !animate || !inkReady.value || reduced;

  inkStyle.value = {
    transform,
    ...(snap ? { transition: "none" } : {}),
  };
  inkVisible.value = true;
  inkReady.value = true;

  if (snap) {
    requestAnimationFrame(() => {
      if (inkStyle.value.transition === "none") {
        inkStyle.value = { transform };
      }
    });
  }
}

function handleOpenSearch() {
  prefsOpen.value = false;
  emit("openSearch");
}

function closeOutside(event: Event) {
  if (
    prefsOpen.value &&
    event.target instanceof Element &&
    !event.target.closest("#preferences, [aria-controls='preferences']")
  ) {
    prefsOpen.value = false;
  }
}

function onKeyDown(event: KeyboardEvent) {
  if (event.isComposing) return;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    handleOpenSearch();
  } else if (event.key === "Escape" && prefsOpen.value) {
    prefsOpen.value = false;
    prefsTriggerRef.value?.focus();
  }
}

let headerObserver: ResizeObserver | null = null;
let navObserver: ResizeObserver | null = null;
let mobileMedia: MediaQueryList | null = null;
let cancelled = false;

function onMobileMediaChange() {
  prefsOpen.value = false;
}

function onWindowResize() {
  syncInkIndicator(false);
  syncNavOverflow();
}

onMounted(() => {
  isApple.value = /Mac|iPhone|iPad/.test(navigator.platform);

  const header = headerRef.value;
  if (header) {
    const measureHeader = () => {
      document.documentElement.style.setProperty("--header-height", `${header.offsetHeight}px`);
    };
    measureHeader();
    headerObserver = new ResizeObserver(measureHeader);
    headerObserver.observe(header);
  }

  const nav = navRef.value;
  if (nav) {
    revealActiveNav(false);
    syncInkIndicator(false);
    syncNavOverflow();
    navObserver = new ResizeObserver(() => {
      syncInkIndicator(false);
      syncNavOverflow();
    });
    navObserver.observe(nav);
    void document.fonts?.ready.then(() => {
      if (!cancelled) {
        revealActiveNav(false);
        syncInkIndicator(false);
        syncNavOverflow();
      }
    });
  }

  document.addEventListener("pointerdown", closeOutside);
  document.addEventListener("focusin", closeOutside);
  document.addEventListener("keydown", onKeyDown);
  window.addEventListener("resize", onWindowResize);
  mobileMedia = window.matchMedia("(max-width: 639.98px)");
  mobileMedia.addEventListener("change", onMobileMediaChange);
});

watch(
  [
    activePath,
    () => props.locale,
    () => props.navigation.pages.length,
    () => props.navigation.moments,
  ],
  async () => {
    await nextTick();
    revealActiveNav(true);
    syncInkIndicator(true);
    syncNavOverflow();
  },
);

onBeforeUnmount(() => {
  cancelled = true;
  headerObserver?.disconnect();
  navObserver?.disconnect();
  document.removeEventListener("pointerdown", closeOutside);
  document.removeEventListener("focusin", closeOutside);
  document.removeEventListener("keydown", onKeyDown);
  window.removeEventListener("resize", onWindowResize);
  mobileMedia?.removeEventListener("change", onMobileMediaChange);
});
</script>

<template>
  <header
    id="site-header"
    ref="headerRef"
    class="sticky top-0 z-30 border-b border-hairline bg-paper/95 pl-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-left))] pr-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-right))] backdrop-blur-sm transition-[background-color,border-color] duration-180 ease-out md:pl-[max(32px,env(safe-area-inset-left))] md:pr-[max(32px,env(safe-area-inset-right))]"
  >
    <div
      class="mx-auto flex min-w-0 max-w-[var(--stream)] flex-wrap items-center gap-x-3 gap-y-0 md:min-h-[54px] md:flex-nowrap md:gap-x-[18px] lg:min-h-14 lg:max-w-[var(--home-measure)] lg:gap-x-7"
    >
      <NuxtLink
        class="order-1 inline-flex min-h-10 min-w-0 flex-1 items-center gap-x-2 no-underline md:order-none md:min-h-0 md:flex-none md:items-baseline"
        to="/"
      >
        <span
          class="truncate font-serif font-reading-bold text-[20px] leading-[1.15] tracking-[-0.02em] whitespace-nowrap md:overflow-visible md:text-clip"
        >
          {{ siteTitle }}
        </span>
      </NuxtLink>
      <nav
        ref="navRef"
        class="relative isolate order-3 -ml-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-left))] -mr-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-right))] flex min-h-9 min-w-0 flex-none basis-full flex-nowrap items-center gap-x-[clamp(14px,4vw,20px)] overflow-x-auto overflow-y-hidden pl-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-left))] pr-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-right))] [scroll-padding-inline:max(clamp(18px,4.8vw,24px),env(safe-area-inset-left))] no-scrollbar md:order-none md:mx-0 md:min-h-[54px] md:flex-1 md:basis-auto md:gap-x-4 md:px-0 md:data-[scrollable]:pr-3 md:[scroll-padding-inline:16px] lg:min-h-14 lg:gap-x-[22px]"
        :style="navMaskStyle"
        data-ink-group
        data-ink-scrollable
        :data-ink-ready="inkReady ? '' : undefined"
        :data-scrollable="isScrollable ? '' : undefined"
        :data-overflow-start="canScrollStart ? '' : undefined"
        :data-overflow-end="canScrollEnd ? '' : undefined"
        :aria-label="t(locale, 'siteNavigation')"
        @scroll.passive="syncNavOverflow"
      >
        <NuxtLink
          v-for="item in navLinks"
          :key="item.href"
          :class="[
            'inline-flex min-h-9 flex-none items-center justify-center gap-1.5 whitespace-nowrap font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline aria-[current=page]:font-ui-semibold aria-[current=page]:text-ink md:min-h-[54px] lg:min-h-14',
            !inkReady && 'aria-[current=page]:shadow-[inset_0_-1.5px_var(--ink)]',
          ]"
          :to="item.href"
          :aria-current="activePath === item.href ? 'page' : undefined"
        >
          {{ item.label }}
        </NuxtLink>
        <span class="ink-track" :style="inkTrackStyle" aria-hidden="true">
          <span v-show="inkVisible" class="ink-marker" :style="inkStyle" />
        </span>
      </nav>
      <div
        class="relative order-2 flex flex-none items-center gap-x-1 md:order-none md:ml-auto md:gap-x-2"
      >
        <button
          type="button"
          class="inline-flex min-h-10 w-10 items-center justify-center rounded-[2px] border-0 bg-transparent p-0 text-secondary transition-[transform,color] duration-160 ease-ink hover:bg-inset hover:text-ink active:scale-[0.985] md:min-h-9 md:w-8"
          :aria-label="t(locale, 'searchArticles')"
          :title="searchTitle"
          aria-haspopup="dialog"
          @click="handleOpenSearch"
        >
          <Search :size="16" :stroke-width="1.65" class="size-4 shrink-0" aria-hidden="true" />
        </button>
        <button
          ref="prefsTriggerRef"
          type="button"
          class="inline-flex min-h-10 w-10 items-center justify-center rounded-[2px] border-0 bg-transparent p-0 text-secondary transition-[transform,color] duration-160 ease-ink hover:bg-inset hover:text-ink active:scale-[0.985] sm:hidden"
          :aria-label="t(locale, 'preferencesMenuLabel')"
          :aria-expanded="prefsOpen"
          aria-controls="preferences"
          @click="prefsOpen = !prefsOpen"
        >
          <Settings :size="16" :stroke-width="1.65" class="size-4 shrink-0" aria-hidden="true" />
        </button>
        <div
          id="preferences"
          :class="[
            prefsOpen
              ? 'absolute top-[calc(100%+4px)] right-0 z-40 flex w-max max-w-[calc(100vw-36px)] items-center gap-2 whitespace-nowrap rounded-[3px] border border-hairline bg-paper py-1 pr-3 pl-1.5 shadow-[0_8px_24px_rgb(25_25_23/10%)]'
              : 'hidden',
            'sm:contents',
          ]"
        >
          <button
            type="button"
            class="inline-flex min-h-10 w-10 flex-none items-center justify-center rounded-[2px] border-0 bg-transparent p-0 text-secondary transition-[transform,color] duration-160 ease-ink hover:bg-inset hover:text-ink active:scale-[0.985] md:min-h-9 md:w-8"
            :aria-label="themeAriaLabel"
            :title="themeAriaLabel"
            @click="emit('cycleTheme')"
          >
            <Sun
              :size="16"
              :stroke-width="1.65"
              class="hidden size-4 shrink-0 [[data-theme-pref='light']_&]:inline-block"
              aria-hidden="true"
            />
            <Moon
              :size="16"
              :stroke-width="1.65"
              class="hidden size-4 shrink-0 [[data-theme-pref='dark']_&]:inline-block"
              aria-hidden="true"
            />
            <Monitor
              :size="16"
              :stroke-width="1.65"
              class="hidden size-4 shrink-0 [[data-theme-pref='system']_&]:inline-block"
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            class="inline-flex min-h-10 flex-none items-center justify-center border-0 bg-transparent px-1.5 font-sans font-ui-medium text-[13px] leading-normal tracking-[0.02em] whitespace-nowrap text-secondary transition-[transform,color] duration-160 ease-ink hover:text-ink active:scale-[0.985] md:min-h-9"
            :lang="nextLanguage"
            :aria-label="nextLangAriaLabel"
            @click="emit('toggleLocale')"
          >
            {{ compactLangLabel }}
          </button>
        </div>
      </div>
    </div>
  </header>
</template>
