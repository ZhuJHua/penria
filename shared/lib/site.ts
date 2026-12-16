import type { CategoryTreeNode, PublicSiteStats, TagWithCount } from "../contracts";
import type { Locale } from "../i18n";
import type { CodeTheme, CustomFontsSettings, SiteSettings } from "../schema";
import { EMPTY_CUSTOM_FONTS } from "./fonts";
import type { ThemePreference } from "./theme";
export const LOCALE_COOKIE = "penria_locale";

export interface PublicSiteSummary {
  title: string;
  description: string;
  defaultLocale: Locale;
  defaultTheme: ThemePreference;
  codeTheme: CodeTheme;
  captionMode: SiteSettings["captionMode"];
  captionLines: string;
  captionCategory: SiteSettings["captionCategory"];
  captionFallback: string;
  author: string;
  startedAt: string;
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
  codeTheme: "vitesse",
  captionMode: "fixed",
  captionLines: "",
  captionCategory: "i",
  captionFallback: "",
  author: "",
  startedAt: "",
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

export interface PublicSidebarSummary {
  categoryTree: CategoryTreeNode[];
  tags: TagWithCount[];
  stats: PublicSiteStats;
}

export interface PublicNavigation {
  admin: boolean;
  moments: boolean;
  pages: { slug: string; title: string }[];
}
export interface PageData {
  navigation?: PublicNavigation;
  sidebar?: PublicSidebarSummary;
  site: PublicSiteSummary;
  locale: Locale;
  theme: ThemePreference;
  setupRequired: boolean;
  baseUrl: string;
}

export function isSafeAdminRedirect(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return null;
  }
  try {
    const parsed = new URL(trimmed, "http://penria.local");
    if (parsed.origin !== "http://penria.local") return null;
    if (!/^\/admin(?:\/|$)/i.test(parsed.pathname)) return null;
    if (/^\/admin\/login\/?$/i.test(parsed.pathname)) return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}
