import type { CustomFontsSettings } from "@penria/schema";
import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type Locale, parseLocale } from "@/i18n";
import { applyFontsToDocument } from "./fonts";
import { LOCALE_COOKIE, type PublicSiteSummary, storePreferenceCookie } from "./site";
import {
  applyThemeToDocument,
  DARK_MEDIA_QUERY,
  nextTheme,
  type ResolvedTheme,
  resolveTheme,
  THEME_COOKIE,
  type ThemePreference,
} from "./theme";

export { LOCALE_COOKIE, type PublicSiteSummary, storePreferenceCookie };
export type FeedbackTone = "info" | "success" | "warning" | "error";

interface ToastItem {
  id: number;
  message: string;
  tone?: FeedbackTone;
  leaving: boolean;
}

interface SiteContextValue {
  site: PublicSiteSummary;
  setSiteFonts: (fonts: CustomFontsSettings) => void;
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setTheme: (next: ThemePreference) => void;
  cycleTheme: () => void;
  setupRequired: boolean;
  toastItem: ToastItem | null;
  toast: (message: string, tone?: FeedbackTone) => void;
  dismissToast: () => void;
}

const SiteContext = createContext<SiteContextValue | null>(null);

interface SitePreferencesProviderProps {
  initialLocale: Locale;
  initialTheme: ThemePreference;
  site: PublicSiteSummary;
  setupRequired: boolean;
  children: ReactNode;
}

export function SitePreferencesProvider({
  initialLocale,
  initialTheme,
  site: initialSite,
  setupRequired,
  children,
}: SitePreferencesProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(() => parseLocale(initialLocale));
  const [theme, setThemeState] = useState<ThemePreference>(initialTheme);
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia(DARK_MEDIA_QUERY).matches : false,
  );
  const [siteFonts, setSiteFontsState] = useState<CustomFontsSettings>(initialSite.fonts);
  const [toastItem, setToastItem] = useState<ToastItem | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const toastExitRef = useRef<number | null>(null);
  const toastIdRef = useRef(0);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    const media = window.matchMedia(DARK_MEDIA_QUERY);
    setSystemDark(media.matches);
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    applyThemeToDocument(theme, systemDark);
  }, [theme, systemDark]);

  const clearToastTimers = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    if (toastExitRef.current !== null) {
      window.clearTimeout(toastExitRef.current);
      toastExitRef.current = null;
    }
  }, []);

  useEffect(() => clearToastTimers, [clearToastTimers]);

  const dismissToast = useCallback(() => {
    clearToastTimers();
    setToastItem((prev) => (prev ? { ...prev, leaving: true } : null));
    toastExitRef.current = window.setTimeout(() => {
      setToastItem(null);
      toastExitRef.current = null;
    }, 160);
  }, [clearToastTimers]);

  const toast = useCallback(
    (message: string, tone?: FeedbackTone) => {
      clearToastTimers();
      const id = ++toastIdRef.current;
      setToastItem({ id, message, tone, leaving: false });
      toastTimerRef.current = window.setTimeout(() => {
        dismissToast();
      }, 3200);
    },
    [clearToastTimers, dismissToast],
  );

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    storePreferenceCookie(LOCALE_COOKIE, next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale(locale === "zh-CN" ? "en" : "zh-CN");
  }, [locale, setLocale]);

  const setTheme = useCallback((next: ThemePreference) => {
    setThemeState(next);
    storePreferenceCookie(THEME_COOKIE, next);
    applyThemeToDocument(next);
  }, []);

  const cycleTheme = useCallback(() => {
    setTheme(nextTheme(theme));
  }, [theme, setTheme]);

  const setSiteFonts = useCallback((fonts: CustomFontsSettings) => {
    setSiteFontsState(fonts);
    applyFontsToDocument(fonts);
  }, []);

  const site = useMemo<PublicSiteSummary>(
    () => ({ ...initialSite, fonts: siteFonts }),
    [initialSite, siteFonts],
  );

  const resolvedTheme = resolveTheme(theme, systemDark);

  const value = useMemo<SiteContextValue>(
    () => ({
      site,
      setSiteFonts,
      locale,
      setLocale,
      toggleLocale,
      theme,
      resolvedTheme,
      setTheme,
      cycleTheme,
      setupRequired,
      toastItem,
      toast,
      dismissToast,
    }),
    [
      site,
      setSiteFonts,
      locale,
      setLocale,
      toggleLocale,
      theme,
      resolvedTheme,
      setTheme,
      cycleTheme,
      setupRequired,
      toastItem,
      toast,
      dismissToast,
    ],
  );

  return createElement(SiteContext.Provider, { value }, children);
}

export function useSite(): SiteContextValue {
  const ctx = useContext(SiteContext);
  if (!ctx) {
    throw new Error("useSite() must be used within SitePreferencesProvider");
  }
  return ctx;
}
