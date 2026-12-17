import {
  buildFontCssVars,
  FONT_SLOT_META,
  FONT_WEIGHT_KEYS,
  getFontStylesheetLinks,
} from "#shared/lib/fonts";
import {
  DARK_MEDIA_QUERY,
  type ResolvedTheme,
  resolveTheme,
  type ThemePreference,
} from "#shared/lib/theme";
import type { CustomFontsSettings } from "#shared/schema";

export function storePreferenceCookie(name: string, value: string): void {
  if (typeof document === "undefined") return;
  const secure =
    typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  // biome-ignore lint/suspicious/noDocumentCookie: must persist before navigation, including on HTTP.
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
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

export function applyFontsToDocument(fonts: CustomFontsSettings | null | undefined): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;

  for (const slot of ["reading", "ui"] as const) {
    const { cssSlot } = FONT_SLOT_META[slot];
    root.style.removeProperty(`--custom-${cssSlot}`);
    for (const key of FONT_WEIGHT_KEYS) {
      root.style.removeProperty(`--${cssSlot}-weight-${key}`);
    }
  }

  const desiredBySlot = new Map(
    getFontStylesheetLinks(fonts).map((item) => [item["data-penria-font-slot"], item.href]),
  );

  for (const slot of ["reading", "ui"] as const) {
    const href = desiredBySlot.get(slot);
    const selector = `link[data-penria-font-slot="${slot}"]`;
    const existingLinks = [...document.head.querySelectorAll<HTMLLinkElement>(selector)];
    if (!href) {
      for (const link of existingLinks) link.remove();
    } else if (existingLinks.length > 0) {
      const [primary, ...duplicates] = existingLinks;
      for (const dup of duplicates) dup.remove();
      if (primary!.getAttribute("href") !== href) {
        primary!.setAttribute("href", href);
      }
    } else {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      link.dataset.penriaFontSlot = slot;
      document.head.append(link);
    }
  }

  for (const [prop, value] of Object.entries(buildFontCssVars(fonts))) {
    root.style.setProperty(prop, value);
  }
}
