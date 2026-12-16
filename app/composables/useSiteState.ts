import { computed, onBeforeUnmount, onMounted, watch } from "vue";
import { type Locale, parseLocale } from "#shared/i18n";
import {
  DEFAULT_PUBLIC_SITE,
  LOCALE_COOKIE,
  type PageData,
  type PublicNavigation,
  type PublicSidebarSummary,
  type PublicSiteSummary,
} from "#shared/lib/site";
import {
  DARK_MEDIA_QUERY,
  nextTheme,
  parseThemePreference,
  type ResolvedTheme,
  resolveTheme,
  THEME_COOKIE,
  type ThemePreference,
} from "#shared/lib/theme";
import type { CodeTheme, CustomFontsSettings } from "#shared/schema";
import {
  applyFontsToDocument,
  applyThemeToDocument,
  storePreferenceCookie,
} from "~/utils/preferences";

const DEFAULT_NAV: PublicNavigation = {
  admin: false,
  moments: false,
  pages: [],
};

function readSystemDark(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(DARK_MEDIA_QUERY).matches
    : false;
}

export function setSsrResponseHeaders(headers: Record<string, string>) {
  if (!import.meta.server) return;
  const event = useRequestEvent();
  if (!event) return;
  for (const [key, value] of Object.entries(headers)) {
    event.res.headers.set(key, value);
  }
}

const DEFAULT_SIDEBAR: PublicSidebarSummary = {
  categoryTree: [],
  tags: [],
  stats: {
    totalPosts: 0,
    totalComments: 0,
    latestActivityAt: null,
  },
};

export function useSiteState() {
  const site = useState<PublicSiteSummary>("penria:site", () => ({ ...DEFAULT_PUBLIC_SITE }));
  const navigation = useState<PublicNavigation>("penria:navigation", () => ({ ...DEFAULT_NAV }));
  const sidebar = useState<PublicSidebarSummary>("penria:sidebar", () => ({ ...DEFAULT_SIDEBAR }));
  const localeState = useState<Locale | null>("penria:locale", () => null);
  const themeState = useState<ThemePreference | null>("penria:theme", () => null);
  const systemDark = useState<boolean>("penria:systemDark", readSystemDark);
  if (typeof window !== "undefined") {
    const matches = readSystemDark();
    if (systemDark.value !== matches) {
      systemDark.value = matches;
    }
  }
  const setupRequired = useState<boolean>("penria:setupRequired", () => false);
  const baseUrl = useState<string>("penria:baseUrl", () => "http://localhost:3000");

  const locale = computed<Locale>(() => localeState.value ?? site.value.defaultLocale);
  const theme = computed<ThemePreference>(() => themeState.value ?? site.value.defaultTheme);
  const resolvedTheme = computed<ResolvedTheme>(() => resolveTheme(theme.value, systemDark.value));

  function hydrate(page: PageData | null | undefined) {
    if (!page) return;
    site.value = page.site;
    if (page.navigation !== undefined) {
      navigation.value = page.navigation;
    }
    if (page.sidebar !== undefined) {
      sidebar.value = page.sidebar;
    }
    if (localeState.value === null) {
      localeState.value = parseLocale(page.locale, page.site.defaultLocale);
    }
    if (themeState.value === null) {
      themeState.value = parseThemePreference(page.theme, page.site.defaultTheme);
    }
    setupRequired.value = page.setupRequired;
    if (page.baseUrl) {
      baseUrl.value = page.baseUrl;
    }
  }

  function setLocale(next: Locale) {
    localeState.value = next;
    storePreferenceCookie(LOCALE_COOKIE, next);
    if (typeof document !== "undefined") {
      document.documentElement.lang = next;
    }
  }

  function toggleLocale() {
    setLocale(locale.value === "en" ? "zh-CN" : "en");
  }

  function setTheme(next: ThemePreference) {
    themeState.value = next;
    storePreferenceCookie(THEME_COOKIE, next);
    if (typeof document !== "undefined") {
      applyThemeToDocument(next, systemDark.value);
    }
  }

  function cycleTheme() {
    setTheme(nextTheme(theme.value));
  }

  function setSiteFonts(fonts: CustomFontsSettings) {
    site.value = { ...site.value, fonts };
    applyFontsToDocument(fonts);
  }

  function setCodeTheme(codeTheme: CodeTheme) {
    site.value = { ...site.value, codeTheme };
    if (typeof document !== "undefined") {
      document.documentElement.dataset.codeTheme = codeTheme;
    }
  }

  function bindSystemTheme() {
    if (typeof window === "undefined") return () => {};
    const media = window.matchMedia(DARK_MEDIA_QUERY);
    const sync = () => {
      systemDark.value = media.matches;
      applyThemeToDocument(theme.value, media.matches);
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }

  return {
    site,
    navigation,
    sidebar,
    locale,
    theme,
    systemDark,
    resolvedTheme,
    setupRequired,
    baseUrl,
    hydrate,
    setLocale,
    toggleLocale,
    setTheme,
    cycleTheme,
    setSiteFonts,
    setCodeTheme,
    bindSystemTheme,
  };
}

export function useSiteData(options: { nav?: boolean } = {}) {
  const includeNav = options.nav ?? true;
  const key = includeNav ? "penria:site" : "penria:site:minimal";
  const requestFetch = useRequestFetch();
  const state = useSiteState();

  const fetchSite = () =>
    includeNav
      ? requestFetch<PageData>("/api/public/site")
      : requestFetch<PageData>("/api/public/site", { query: { nav: "0" } });

  const nuxtApp = import.meta.server
    ? (useNuxtApp() as ReturnType<typeof useNuxtApp> & {
        _penriaSitePromises?: Record<string, Promise<PageData> | undefined>;
      })
    : null;

  const asyncData = useAsyncData<PageData>(
    key,
    () => {
      if (nuxtApp) {
        nuxtApp._penriaSitePromises ??= {};
        nuxtApp._penriaSitePromises[key] ??= fetchSite();
        return nuxtApp._penriaSitePromises[key];
      }
      return fetchSite();
    },
    {
      getCachedData: (cacheKey, app) => app.payload.data[cacheKey] ?? app.static.data[cacheKey],
    },
  );

  watch(
    asyncData.data,
    (next) => {
      state.hydrate(next);
    },
    { immediate: true, flush: "sync" },
  );

  return {
    ...state,
    ready: asyncData,
    pageData: asyncData.data,
    refreshSite: asyncData.refresh,
  };
}

export function usePublicSite() {
  return useSiteData({ nav: true });
}

export function useSystemThemeSync() {
  const { bindSystemTheme } = useSiteState();
  let unbind: (() => void) | undefined;

  onMounted(() => {
    unbind = bindSystemTheme();
  });

  onBeforeUnmount(() => {
    unbind?.();
  });
}
