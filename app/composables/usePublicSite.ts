import type { MaybeRefOrGetter } from "vue";
import { type Locale, t } from "#shared/i18n";
import { buildFontCssVars, getFontStylesheetLinks } from "#shared/lib/fonts";
import {
  DEFAULT_PUBLIC_SITE,
  LOCALE_COOKIE,
  type PageData,
  type PublicNavigation,
  type PublicSiteSummary,
  storePreferenceCookie,
} from "#shared/lib/site";

export interface PublicHeadOptions {
  title?: string;
  description?: string;
  cover?: string;
  article?: boolean;
  pageNumber?: number;
  noIndex?: boolean;
  katexCssHref?: string;
  hasMermaid?: boolean;
}

const DEFAULT_NAV: PublicNavigation = {
  admin: false,
  moments: false,
  pages: [],
};

export function setSsrResponseHeaders(headers: Record<string, string>) {
  if (!import.meta.server) return;
  const event = useRequestEvent();
  if (!event) return;
  for (const [key, value] of Object.entries(headers)) {
    event.res.headers.set(key, value);
  }
}

export function usePublicSite() {
  const nuxtApp = useNuxtApp() as ReturnType<typeof useNuxtApp> & {
    _penriaPublicSitePromise?: Promise<PageData>;
  };
  const requestFetch = useRequestFetch();
  const asyncData = useAsyncData<PageData>(
    "public-site",
    () => {
      if (import.meta.server) {
        nuxtApp._penriaPublicSitePromise ??= requestFetch<PageData>("/api/public/site");
        return nuxtApp._penriaPublicSitePromise;
      }
      return requestFetch<PageData>("/api/public/site");
    },
    {
      getCachedData: (key, app) => app.payload.data[key] ?? app.static.data[key],
    },
  );
  const { data, refresh } = asyncData;

  const localeState = useState<Locale | null>("penria-locale", () => null);
  const { seedTheme, theme, resolvedTheme, setTheme, cycleTheme, bindSystemTheme } = useTheme(
    data.value?.theme ?? DEFAULT_PUBLIC_SITE.defaultTheme,
  );

  watch(
    data,
    (next) => {
      if (!next) return;
      if (localeState.value === null) localeState.value = next.locale;
      seedTheme(next.theme);
    },
    { immediate: true },
  );

  const site = computed<PublicSiteSummary>(() => data.value?.site ?? DEFAULT_PUBLIC_SITE);
  const navigation = computed<PublicNavigation>(() => data.value?.navigation ?? DEFAULT_NAV);
  const locale = computed<Locale>(
    () => localeState.value ?? data.value?.locale ?? DEFAULT_PUBLIC_SITE.defaultLocale,
  );
  const setupRequired = computed<boolean>(() => data.value?.setupRequired ?? false);
  const baseUrl = computed<string>(() => data.value?.baseUrl ?? "http://localhost:3000");

  function setLocale(next: Locale) {
    localeState.value = next;
    storePreferenceCookie(LOCALE_COOKIE, next);
  }

  function toggleLocale() {
    setLocale(locale.value === "en" ? "zh-CN" : "en");
  }

  return {
    ready: asyncData,
    pageData: data,
    site,
    navigation,
    locale,
    theme,
    resolvedTheme,
    setupRequired,
    baseUrl,
    setLocale,
    toggleLocale,
    setTheme,
    cycleTheme,
    bindSystemTheme,
    refreshSite: refresh,
  };
}

export function usePublicSiteHead() {
  const { site, locale, theme, resolvedTheme, setupRequired } = usePublicSite();

  useHead(() => {
    const s = site.value;
    const { head } = s;
    const author = head.meta?.author || s.author;
    const favicon = head.favicon || "/favicon.svg";
    const isSvg = favicon.startsWith("data:image/svg+xml") || /\.svg(?:[?#].*)?$/i.test(favicon);
    const fontVars = buildFontCssVars(s.fonts);
    const styleString = Object.entries(fontVars)
      .map(([prop, val]) => `${prop}:${val}`)
      .join(";");

    const meta: Array<{ key: string; name: string; content: string }> = [];
    if (head.meta?.keywords) {
      meta.push({ key: "keywords", name: "keywords", content: head.meta.keywords });
    }
    if (author) {
      meta.push({ key: "author", name: "author", content: author });
    }
    if (head.verification?.google) {
      meta.push({
        key: "google-site-verification",
        name: "google-site-verification",
        content: head.verification.google,
      });
    }
    if (head.verification?.bing) {
      meta.push({ key: "msvalidate.01", name: "msvalidate.01", content: head.verification.bing });
    }
    if (head.verification?.baidu) {
      meta.push({
        key: "baidu-site-verification",
        name: "baidu-site-verification",
        content: head.verification.baidu,
      });
    }

    const link: Array<
      | { key: string; rel: "icon"; href: string; type?: string }
      | { key: string; rel: "stylesheet"; href: string; "data-penria-font-slot": string }
      | { key: string; rel: "alternate"; type: string; title: string; href: string }
    > = [
      { key: "favicon", rel: "icon", href: favicon, type: isSvg ? "image/svg+xml" : undefined },
      ...getFontStylesheetLinks(s.fonts).map((item) => ({
        key: `penria-font-${item["data-penria-font-slot"]}`,
        ...item,
      })),
    ];

    if (!setupRequired.value) {
      link.push(
        {
          key: "rss-feed",
          rel: "alternate",
          type: "application/rss+xml",
          title: `${s.title} RSS`,
          href: "/rss.xml",
        },
        {
          key: "atom-feed",
          rel: "alternate",
          type: "application/atom+xml",
          title: `${s.title} Atom`,
          href: "/atom.xml",
        },
      );
    }

    return {
      htmlAttrs: {
        lang: locale.value,
        "data-theme-pref": theme.value,
        "data-theme": resolvedTheme.value,
        class: resolvedTheme.value === "dark" ? "dark" : undefined,
        style: styleString || undefined,
      },
      meta,
      link,
    };
  });
}

export function usePublicHead(options: MaybeRefOrGetter<PublicHeadOptions> = {}) {
  const { site, locale, baseUrl } = usePublicSite();
  const route = useRoute();

  useHead(() => {
    const opts = toValue(options);
    const s = site.value;
    const description = (opts.description || s.head.meta?.description || s.description).trim();
    const canonical = new URL(baseUrl.value);
    canonical.pathname = route.path;
    if (opts.pageNumber && opts.pageNumber > 1) {
      canonical.searchParams.set("page", String(opts.pageNumber));
    }

    const meta: Array<
      | { key: string; name: string; content: string }
      | { key: string; property: string; content: string }
    > = [
      { key: "og:type", property: "og:type", content: opts.article ? "article" : "website" },
      { key: "og:title", property: "og:title", content: opts.title || s.title },
      { key: "og:url", property: "og:url", content: canonical.href },
    ];
    if (opts.noIndex) {
      meta.push({ key: "robots", name: "robots", content: "noindex, nofollow" });
    }
    if (description) {
      meta.push(
        { key: "description", name: "description", content: description },
        { key: "og:description", property: "og:description", content: description },
      );
    }
    if (opts.cover) {
      meta.push({
        key: "og:image",
        property: "og:image",
        content: new URL(opts.cover, baseUrl.value).href,
      });
    }

    const link: Array<
      | { key: string; rel: "canonical"; href: string }
      | { key: string; rel: "stylesheet"; href: string }
    > = [{ key: "canonical", rel: "canonical", href: canonical.href }];
    if (opts.katexCssHref) {
      link.push({ key: "katex-css", rel: "stylesheet", href: opts.katexCssHref });
    }

    return {
      title: opts.title ? `${opts.title} · ${s.title}` : s.title,
      meta,
      link,
      bodyAttrs: opts.hasMermaid
        ? {
            "data-diagram-source": t(locale.value, "diagramSource"),
            "data-diagram-view": t(locale.value, "diagramView"),
          }
        : undefined,
    };
  });
}
