import { storePreferenceCookie } from "#shared/lib/site";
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

export function useTheme(initialFallback: ThemePreference = "system") {
  const themeState = useState<ThemePreference | null>("penria-theme", () => null);
  const systemDark = useState<boolean>("penria-system-dark", () => false);

  const theme = computed<ThemePreference>(() => themeState.value ?? initialFallback);
  const resolvedTheme = computed<ResolvedTheme>(() => resolveTheme(theme.value, systemDark.value));

  function seedTheme(pref: ThemePreference) {
    if (themeState.value === null) {
      themeState.value = parseThemePreference(pref, initialFallback);
    }
  }

  function setTheme(next: ThemePreference) {
    themeState.value = next;
    storePreferenceCookie(THEME_COOKIE, next);
    if (import.meta.client) {
      applyThemeToDocument(next, systemDark.value);
    }
  }

  function cycleTheme() {
    setTheme(nextTheme(theme.value));
  }

  function bindSystemTheme() {
    if (!import.meta.client) return () => {};
    const media = window.matchMedia(DARK_MEDIA_QUERY);
    systemDark.value = media.matches;
    const sync = () => {
      systemDark.value = media.matches;
      applyThemeToDocument(theme.value, media.matches);
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }

  return {
    theme,
    resolvedTheme,
    seedTheme,
    setTheme,
    cycleTheme,
    bindSystemTheme,
  };
}
