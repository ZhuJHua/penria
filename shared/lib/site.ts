import type { CategoryTreeNode, PublicSiteStats, TagWithCount } from "../contracts";
import type { Locale } from "../i18n";
import type { CodeTheme, CustomFontsSettings, SiteMotifSettings, SiteSettings } from "../schema";
import { EMPTY_CUSTOM_FONTS } from "./fonts";
import { DEFAULT_SITE_MOTIF } from "./motif";
import type { ThemePreference } from "./theme";
export const LOCALE_COOKIE = "penria_locale";

export interface PublicSiteSummary {
  title: string;
  description: string;
  defaultLocale: Locale;
  defaultTheme: ThemePreference;
  codeTheme: CodeTheme;
  caption: string;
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
  motif: SiteMotifSettings;
}

export const DEFAULT_PUBLIC_SITE: PublicSiteSummary = {
  title: "Penria",
  description: "",
  defaultLocale: "zh-CN",
  defaultTheme: "system",
  codeTheme: "vitesse",
  caption: "",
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
  motif: DEFAULT_SITE_MOTIF,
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

export type DocumentZone = "public" | "admin" | "auth" | "setup" | "api" | "external";

export function normalizePagePath(pathname: string): string {
  return (
    pathname
      .toLowerCase()
      .replace(/\/+$/, "")
      .replace(/\/index\.html$/, "")
      .replace(/\.html$/, "") || "/"
  );
}

export function resolveDocumentZone(pathOrHref: string): DocumentZone {
  const trimmed = pathOrHref.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "external";
  }
  const pathname = trimmed.split(/[?#]/, 1)[0] ?? "/";
  const path = normalizePagePath(pathname);
  if (path === "/api" || path.startsWith("/api/")) return "api";
  if (path === "/setup" || path.startsWith("/setup/")) return "setup";
  if (path === "/admin/login" || path.startsWith("/admin/login/")) return "auth";
  if (path === "/admin" || path.startsWith("/admin/")) return "admin";
  return "public";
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
