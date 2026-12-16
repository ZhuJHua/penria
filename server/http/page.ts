import { parseLocale } from "../../shared/i18n";
import {
  DEFAULT_PUBLIC_SITE,
  LOCALE_COOKIE,
  type PageData,
  type PublicNavigation,
} from "../../shared/lib/site";
import { parseThemePreference, THEME_COOKIE } from "../../shared/lib/theme";
import type { PenriaRuntime } from "../core";
import { getAdmin, readCookie } from "./access";
import { getHost } from "./runtime";

export async function getPageData(request: Request): Promise<PageData> {
  const host = await getHost();
  const runtime = host.getRuntime();
  // Await navigation before rendering the layout so CSP directives precede streaming.
  const url = new URL(request.url);
  const skipNavigation =
    url.searchParams.get("nav") === "0" || /^\/(?:admin|setup)(?:\/|$)/i.test(url.pathname);
  const [settings, navigation] = await Promise.all([
    runtime?.settings.getPublic(),
    skipNavigation ? undefined : getNavigation(request, runtime),
  ]);
  const site = settings ?? DEFAULT_PUBLIC_SITE;
  return {
    site,
    navigation,
    locale: parseLocale(readCookie(request.headers, LOCALE_COOKIE), site.defaultLocale),
    theme: parseThemePreference(readCookie(request.headers, THEME_COOKIE), site.defaultTheme),
    setupRequired: host.isSetupRequired(),
    baseUrl: host.getConfig().server.baseUrl,
  };
}

async function getNavigation(
  request: Request,
  runtime: PenriaRuntime | null,
): Promise<PublicNavigation> {
  if (!runtime) return { admin: false, moments: false, pages: [] };
  const [pages, hasPublic, admin] = await Promise.all([
    runtime.pages.listNavPages(),
    runtime.moments.hasPublicMoments(),
    request.headers.has("cookie") ? getAdmin(request.headers, { disableRefresh: true }) : null,
  ]);
  const moments =
    hasPublic || !!(admin && (await runtime.moments.listAdmin({ pageSize: 1 })).length);
  return { pages, admin: !!admin, moments };
}
