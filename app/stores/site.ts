import { defineStore, skipHydrate } from "pinia";
import { computed, ref } from "vue";
import { type Locale, t } from "#shared/i18n";
import { MOTIF_CATALOG, type MotifId, resolveActiveMotif } from "#shared/lib/motif";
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
  type ResolvedTheme,
  resolveTheme,
  THEME_COOKIE,
  type ThemePreference,
} from "#shared/lib/theme";
import type {
  CodeTheme,
  CustomFontsSettings,
  MotifDensity,
  SiteMotifSettings,
} from "#shared/schema";
import {
  applyFontsToDocument,
  applyThemeToDocument,
  storePreferenceCookie,
} from "~/utils/preferences";

export const SITE_ONCE_KEY = "penria:site";
export const SITE_MINIMAL_ONCE_KEY = "penria:site:minimal";

function readSystemDark(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(DARK_MEDIA_QUERY).matches
    : false;
}

export const useSiteStore = defineStore("site", () => {
  const site = ref<PublicSiteSummary>({ ...DEFAULT_PUBLIC_SITE });
  const navigation = ref<PublicNavigation>({ admin: false, moments: false, pages: [] });
  const sidebar = ref<PublicSidebarSummary>({
    categoryTree: [],
    tags: [],
    stats: {
      totalPosts: 0,
      totalComments: 0,
      latestActivityAt: null,
    },
  });
  const localeState = ref<Locale | null>(null);
  const themeState = ref<ThemePreference | null>(null);
  const systemDark = skipHydrate(ref<boolean>(readSystemDark()));
  const setupRequired = ref<boolean>(false);
  const baseUrl = ref<string>("http://localhost:3000");
  const referenceTime = ref<Date | null>(null);
  const motifGreetingDismissed = ref<boolean>(false);

  const locale = computed<Locale>(() => localeState.value ?? site.value.defaultLocale);
  const theme = computed<ThemePreference>(() => themeState.value ?? site.value.defaultTheme);
  const resolvedTheme = computed<ResolvedTheme>(() => resolveTheme(theme.value, systemDark.value));
  const effectiveMotif = computed<MotifId | null>(() =>
    resolveActiveMotif(site.value.motif, referenceTime.value ?? undefined),
  );
  const motifDensity = computed<MotifDensity>(() => site.value.motif.density);
  const motifGreeting = computed<string>(() => {
    const id = effectiveMotif.value;
    if (!id) return "";
    return (
      site.value.motif.greeting.trim() || t(locale.value, MOTIF_CATALOG[id].defaultGreetingKey)
    );
  });

  function ensureReferenceTime(): Date {
    referenceTime.value ??= new Date();
    return referenceTime.value;
  }

  function refreshReferenceTime(): void {
    referenceTime.value = new Date();
  }

  function applySiteData(page: PageData) {
    site.value = page.site;
    if (page.navigation !== undefined) navigation.value = page.navigation;
    if (page.sidebar !== undefined) sidebar.value = page.sidebar;
    localeState.value ??= page.locale;
    themeState.value ??= page.theme;
    setupRequired.value = page.setupRequired;
    baseUrl.value = page.baseUrl;
  }

  async function fetchSite(includeNav = true): Promise<void> {
    const requestFetch = useRequestFetch();
    try {
      const page = includeNav
        ? await requestFetch<PageData>("/api/public/site")
        : await requestFetch<PageData>("/api/public/site", { query: { nav: "0" } });
      applySiteData(page);
    } catch (err) {
      const status = (err as { statusCode?: number })?.statusCode ?? 503;
      const message = (err as { statusMessage?: string })?.statusMessage;
      throw createError({ statusCode: status, statusMessage: message, fatal: true });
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

  function setSiteMotif(motif: SiteMotifSettings) {
    site.value = { ...site.value, motif };
    motifGreetingDismissed.value = false;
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
    localeState,
    themeState,
    systemDark,
    setupRequired,
    baseUrl,
    referenceTime,
    motifGreetingDismissed,
    ensureReferenceTime,
    refreshReferenceTime,
    locale,
    theme,
    resolvedTheme,
    effectiveMotif,
    motifDensity,
    motifGreeting,
    applySiteData,
    fetchSite,
    setLocale,
    toggleLocale,
    setTheme,
    cycleTheme,
    setSiteFonts,
    setCodeTheme,
    setSiteMotif,
    bindSystemTheme,
  };
});
