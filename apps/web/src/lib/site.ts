import type { CustomFontsSettings, SiteSettings } from "@penria/schema";
import type { Locale } from "@/i18n";
import { EMPTY_CUSTOM_FONTS } from "./fonts";
import type { ThemePreference } from "./theme";
export const LOCALE_COOKIE = "penria_locale";

export interface PublicSiteSummary {
  title: string;
  description: string;
  defaultLocale: Locale;
  defaultTheme: ThemePreference;
  captionMode: SiteSettings["captionMode"];
  captionLines: string;
  captionCategory: SiteSettings["captionCategory"];
  captionFallback: string;
  author: string;
  startedAt: string;
  about: string;
  footerHtml: string;
  rssFullText: boolean;
  head: SiteSettings["head"];
  comments: {
    moderation: SiteSettings["comments"]["moderation"];
    requireEmail: boolean;
    gravatarEnabled: boolean;
  };
  fonts: CustomFontsSettings;
}

export const DEFAULT_PUBLIC_SITE: PublicSiteSummary = {
  title: "Penria",
  description: "",
  defaultLocale: "zh-CN",
  defaultTheme: "system",
  captionMode: "fixed",
  captionLines: "",
  captionCategory: "i",
  captionFallback: "",
  author: "",
  startedAt: "",
  about: "",
  footerHtml: "",
  rssFullText: false,
  head: {},
  comments: {
    moderation: "first-time",
    requireEmail: false,
    gravatarEnabled: false,
  },
  fonts: EMPTY_CUSTOM_FONTS,
};

export function storePreferenceCookie(name: string, value: string): void {
  if (typeof document === "undefined") return;
  const secure =
    typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  // biome-ignore lint/suspicious/noDocumentCookie: must persist before navigation, including on HTTP.
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

export interface PublicNavigation {
  admin: boolean;
  moments: boolean;
  pages: { slug: string; title: string }[];
}
export interface PageData {
  navigation?: PublicNavigation;
  site: PublicSiteSummary;
  locale: Locale;
  theme: ThemePreference;
  setupRequired: boolean;
  baseUrl: string;
}

export function isSafeAdminRedirect(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/admin") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return null;
  }
  try {
    const parsed = new URL(trimmed, "http://penria.local");
    if (parsed.origin !== "http://penria.local") return null;
    if (parsed.pathname !== "/admin" && !parsed.pathname.startsWith("/admin/")) return null;
    if (parsed.pathname === "/admin/login" || parsed.pathname === "/admin/login/") return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}
