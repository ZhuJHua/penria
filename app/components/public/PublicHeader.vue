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
const inkVisible = ref(false);
const inkReady = ref(false);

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
    syncInkIndicator(false);
    navObserver = new ResizeObserver(() => syncInkIndicator(false));
    navObserver.observe(nav);
    void document.fonts?.ready.then(() => {
      if (!cancelled) syncInkIndicator(false);
    });
  }

  document.addEventListener("pointerdown", closeOutside);
  document.addEventListener("focusin", closeOutside);
  document.addEventListener("keydown", onKeyDown);
  window.addEventListener("resize", onWindowResize);
  mobileMedia = window.matchMedia("(max-width:640px)");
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
    syncInkIndicator(true);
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
  <header id="site-header" ref="headerRef" class="site-header shell">
    <div class="header-bar home-width">
      <NuxtLink class="brand" to="/">
        <span class="wordmark">{{ siteTitle }}</span>
      </NuxtLink>
      <nav
        ref="navRef"
        class="site-nav"
        data-ink-group
        :data-ink-ready="inkReady ? '' : undefined"
        :aria-label="t(locale, 'siteNavigation')"
      >
        <NuxtLink
          v-for="item in navLinks"
          :key="item.href"
          class="nav-link"
          :to="item.href"
          :aria-current="activePath === item.href ? 'page' : undefined"
        >
          {{ item.label }}
        </NuxtLink>
        <span class="ink-track" aria-hidden="true">
          <span v-show="inkVisible" class="ink-marker" :style="inkStyle" />
        </span>
      </nav>
      <div class="utilities">
        <button
          type="button"
          class="quiet icon-button utility-search"
          :aria-label="t(locale, 'searchArticles')"
          :title="searchTitle"
          aria-haspopup="dialog"
          @click="handleOpenSearch"
        >
          <Search :size="16" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
        </button>
        <button
          ref="prefsTriggerRef"
          type="button"
          class="quiet icon-button utility-mobile-prefs"
          :aria-label="t(locale, 'preferencesMenuLabel')"
          :aria-expanded="prefsOpen"
          aria-controls="preferences"
          @click="prefsOpen = !prefsOpen"
        >
          <Settings :size="16" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
        </button>
        <div id="preferences" class="utility-desktop-prefs">
          <button
            type="button"
            class="quiet icon-button"
            :aria-label="themeAriaLabel"
            :title="themeAriaLabel"
            @click="emit('cycleTheme')"
          >
            <Sun
              :size="16"
              :stroke-width="1.65"
              class="od-icon theme-glyph theme-light"
              aria-hidden="true"
            />
            <Moon
              :size="16"
              :stroke-width="1.65"
              class="od-icon theme-glyph theme-dark"
              aria-hidden="true"
            />
            <Monitor
              :size="16"
              :stroke-width="1.65"
              class="od-icon theme-glyph theme-system"
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            class="quiet utility-lang"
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
