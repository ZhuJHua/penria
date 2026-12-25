import { storeToRefs } from "pinia";
import { type MaybeRefOrGetter, toValue } from "vue";
import { t } from "#shared/i18n";
import { buildFontCssVars, getFontStylesheetLinks } from "#shared/lib/fonts";
import { buildMotifCssVars } from "#shared/lib/motif";
import { useSiteStore } from "~/stores/site";

export interface SiteHeadOptions {
  mode?: "public" | "admin";
  noIndex?: MaybeRefOrGetter<boolean>;
  editorPreview?: MaybeRefOrGetter<boolean>;
  motif?: boolean;
}

export interface PublicHeadOptions {
  title?: string;
  description?: string;
  cover?: string;
  article?: boolean;
  pageNumber?: number;
  noIndex?: boolean;
  hasMermaid?: boolean;
}

export function useSiteHead(options: SiteHeadOptions = {}) {
  const { site, locale, theme, resolvedTheme, effectiveMotif, setupRequired } = storeToRefs(
    useSiteStore(),
  );

  useHead(() => {
    const mode = options.mode ?? "public";
    const isPublic = mode === "public";
    const showMotif = options.motif ?? isPublic;
    const noIndex = toValue(options.noIndex) ?? mode === "admin";
    const isEditorPreview = Boolean(toValue(options.editorPreview));

    const s = site.value;
    const { head } = s;
    const author = head.meta?.author || s.author;
    const favicon = head.favicon || "/favicon.svg";
    const isSvg = favicon.startsWith("data:image/svg+xml") || /\.svg(?:[?#].*)?$/i.test(favicon);
    const fontVars = buildFontCssVars(s.fonts);
    const motifVars = showMotif ? buildMotifCssVars(effectiveMotif.value) : {};
    const styleString = Object.entries({ ...fontVars, ...motifVars })
      .map(([prop, val]) => `${prop}:${val}`)
      .join(";");

    const meta: Array<{ key: string; name: string; content: string }> = [];
    if (noIndex) {
      meta.push({ key: "robots", name: "robots", content: "noindex, nofollow" });
    }
    if (isPublic) {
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

    if (isPublic && !setupRequired.value) {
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

    const script: Array<{
      key: string;
      src: string;
      defer: boolean;
      "data-website-id"?: string;
      "data-domains"?: string;
    }> = [];
    const analytics = head.analytics;
    if (isPublic && !setupRequired.value && analytics?.scriptUrl) {
      script.push({
        key: "penria-analytics",
        src: analytics.scriptUrl,
        defer: true,
        ...(analytics.websiteId ? { "data-website-id": analytics.websiteId } : {}),
        ...(analytics.domains ? { "data-domains": analytics.domains } : {}),
      });
    }

    return {
      htmlAttrs: {
        lang: locale.value,
        "data-theme-pref": theme.value,
        "data-theme": resolvedTheme.value,
        "data-code-theme": s.codeTheme,
        "data-motif": showMotif ? (effectiveMotif.value ?? undefined) : undefined,
        class: resolvedTheme.value === "dark" ? "dark" : undefined,
        style: styleString || undefined,
      },
      bodyAttrs: isEditorPreview
        ? {
            "data-diagram-source": t(locale.value, "diagramSource"),
            "data-diagram-view": t(locale.value, "diagramView"),
          }
        : undefined,
      meta,
      link,
      ...(script.length > 0 ? { script } : {}),
    };
  });
}

export function usePublicHead(options: MaybeRefOrGetter<PublicHeadOptions> = {}) {
  const { site, locale, baseUrl } = storeToRefs(useSiteStore());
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

    const link: Array<{ key: string; rel: "canonical"; href: string }> = [
      { key: "canonical", rel: "canonical", href: canonical.href },
    ];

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
