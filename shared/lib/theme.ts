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

export const THEME_BOOT_SCRIPT = `(()=>{const root=document.documentElement,p=root.dataset.themePref,d=p==="dark"||(p==="system"&&matchMedia("${DARK_MEDIA_QUERY}").matches);root.dataset.theme=d?"dark":"light";root.classList.toggle("dark",d);document.addEventListener("pointerdown",()=>root.dataset.pointerFocus="",true);document.addEventListener("keydown",e=>{if(["Shift","Control","Alt","Meta","AltGraph"].includes(e.key))return;if(e.key==="Tab"){delete root.dataset.pointerFocus;return}const a=document.activeElement;const ed=a&&(a.tagName==="TEXTAREA"||a.isContentEditable||(a.tagName==="INPUT"&&!["button","submit","reset","checkbox","radio","range","file","color","image"].includes((a.type||"").toLowerCase()))||(a.getAttribute&&a.getAttribute("role")==="spinbutton"));if(!ed)delete root.dataset.pointerFocus},true)})();`;
