export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_COOKIE = "penria_theme";
export const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)";

const THEME_ORDER: readonly ThemePreference[] = ["system", "light", "dark"];

export function parseThemePreference(
  raw: string | null | undefined,
  fallback: ThemePreference = "system",
): ThemePreference {
  if (raw === "light" || raw === "dark" || raw === "system") return raw;
  return fallback;
}

export function resolveTheme(pref: ThemePreference, systemDark: boolean): ResolvedTheme {
  if (pref === "dark") return "dark";
  if (pref === "light") return "light";
  return systemDark ? "dark" : "light";
}

export function nextTheme(current: ThemePreference): ThemePreference {
  const index = THEME_ORDER.indexOf(current);
  return THEME_ORDER[(index + 1) % THEME_ORDER.length] ?? "system";
}

export function applyThemeToDocument(pref: ThemePreference, systemDark?: boolean): ResolvedTheme {
  const isDark =
    systemDark ?? (typeof window !== "undefined" && window.matchMedia(DARK_MEDIA_QUERY).matches);
  const resolved = resolveTheme(pref, isDark);
  if (typeof document !== "undefined") {
    document.documentElement.dataset.themePref = pref;
    document.documentElement.dataset.theme = resolved;
    document.documentElement.classList.toggle("dark", resolved === "dark");
  }
  return resolved;
}

export const THEME_BOOT_SCRIPT = `(()=>{const root=document.documentElement,p=root.dataset.themePref,d=p==="dark"||(p==="system"&&matchMedia("${DARK_MEDIA_QUERY}").matches);root.dataset.theme=d?"dark":"light";root.classList.toggle("dark",d);document.addEventListener("pointerdown",()=>root.dataset.pointerFocus="",true);document.addEventListener("keydown",e=>{if(e.key==="Tab")delete root.dataset.pointerFocus},true)})();`;
