import { computed, onMounted, onUnmounted, watch } from "vue";
import { type Locale, parseLocale } from "#shared/i18n";
import { applyFontsToDocument } from "#shared/lib/fonts";
import {
  DEFAULT_PUBLIC_SITE,
  LOCALE_COOKIE,
  type PageData,
  type PublicSiteSummary,
  storePreferenceCookie,
} from "#shared/lib/site";
import {
  applyThemeToDocument,
  DARK_MEDIA_QUERY,
  nextTheme,
  parseThemePreference,
  type ResolvedTheme,
  resolveTheme,
  THEME_COOKIE,
  type ThemePreference,
} from "#shared/lib/theme";
import type { CustomFontsSettings } from "#shared/schema";

export type FeedbackTone = "info" | "success" | "warning" | "error";

export interface ToastItem {
  id: number;
  message: string;
  tone?: FeedbackTone;
  leaving: boolean;
}

let toastTimer: number | null = null;
let toastExitTimer: number | null = null;
let toastSeq = 0;

function clearToastTimers() {
  if (typeof window === "undefined") return;
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (toastExitTimer !== null) {
    window.clearTimeout(toastExitTimer);
    toastExitTimer = null;
  }
}

export function useAdminLocale() {
  const site = useState<PublicSiteSummary>("penria:admin:site", () => ({ ...DEFAULT_PUBLIC_SITE }));
  const locale = useState<Locale>("penria:admin:locale", () => "zh-CN");
  const theme = useState<ThemePreference>("penria:admin:theme", () => "system");
  const systemDark = useState<boolean>("penria:admin:systemDark", () => false);
  const setupRequired = useState<boolean>("penria:admin:setupRequired", () => false);
  const toastItem = useState<ToastItem | null>("penria:admin:toast", () => null);

  const resolvedTheme = computed<ResolvedTheme>(() => resolveTheme(theme.value, systemDark.value));

  function hydrateFromPageData(page: PageData | null | undefined) {
    if (!page) return;
    site.value = page.site;
    locale.value = parseLocale(page.locale);
    theme.value = parseThemePreference(page.theme);
    setupRequired.value = page.setupRequired;
  }

  function setLocale(next: Locale) {
    locale.value = next;
    storePreferenceCookie(LOCALE_COOKIE, next);
    if (typeof document !== "undefined") {
      document.documentElement.lang = next;
    }
  }

  function toggleLocale() {
    setLocale(locale.value === "zh-CN" ? "en" : "zh-CN");
  }

  function setTheme(next: ThemePreference) {
    theme.value = next;
    storePreferenceCookie(THEME_COOKIE, next);
    applyThemeToDocument(next, systemDark.value);
  }

  function cycleTheme() {
    setTheme(nextTheme(theme.value));
  }

  function setSiteFonts(fonts: CustomFontsSettings) {
    site.value = { ...site.value, fonts };
    applyFontsToDocument(fonts);
  }

  function dismissToast() {
    clearToastTimers();
    if (!toastItem.value) return;
    toastItem.value = { ...toastItem.value, leaving: true };
    if (typeof window !== "undefined") {
      toastExitTimer = window.setTimeout(() => {
        toastItem.value = null;
        toastExitTimer = null;
      }, 160);
    } else {
      toastItem.value = null;
    }
  }

  function toast(message: string, tone?: FeedbackTone) {
    clearToastTimers();
    const id = ++toastSeq;
    toastItem.value = { id, message, tone, leaving: false };
    if (typeof window !== "undefined") {
      toastTimer = window.setTimeout(() => {
        dismissToast();
      }, 3200);
    }
  }

  return {
    site,
    locale,
    theme,
    systemDark,
    resolvedTheme,
    setupRequired,
    toastItem,
    hydrateFromPageData,
    setLocale,
    toggleLocale,
    setTheme,
    cycleTheme,
    setSiteFonts,
    toast,
    dismissToast,
  };
}

/** Sync locale and theme preferences with documentElement & prefers-color-scheme in layouts. */
export function useSyncDocumentPreferences() {
  const { locale, theme, systemDark } = useAdminLocale();

  let media: MediaQueryList | null = null;
  const onChange = (event: MediaQueryListEvent) => {
    systemDark.value = event.matches;
    applyThemeToDocument(theme.value, event.matches);
  };

  onMounted(() => {
    document.documentElement.lang = locale.value;
    media = window.matchMedia(DARK_MEDIA_QUERY);
    systemDark.value = media.matches;
    applyThemeToDocument(theme.value, media.matches);
    media.addEventListener("change", onChange);
  });

  onUnmounted(() => {
    media?.removeEventListener("change", onChange);
  });

  watch(locale, (next) => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = next;
    }
  });

  watch([theme, systemDark], ([nextThemePref, isDark]) => {
    applyThemeToDocument(nextThemePref, isDark);
  });
}

export const useSite = useAdminLocale;
