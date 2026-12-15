import { computed, type MaybeRefOrGetter, toValue } from "vue";
import { t } from "#shared/i18n";
import { buildFontCssVars, getFontStylesheetLinks } from "#shared/lib/fonts";
import type { PageData } from "#shared/lib/site";
import { THEME_BOOT_SCRIPT } from "#shared/lib/theme";
import { AdminApiError } from "~/utils/admin-api";
import { authClient } from "~/utils/auth-client";
import { useAdminLocale } from "./useAdminLocale";

export function useAdminSession() {
  const sessionExpired = useState<boolean>("penria:admin:sessionExpired", () => false);

  function markSessionExpired() {
    sessionExpired.value = true;
  }

  function clearSessionExpired() {
    sessionExpired.value = false;
  }

  function handleUnauthorized(err: unknown): boolean {
    if (err instanceof AdminApiError && err.status === 401) {
      sessionExpired.value = true;
      return true;
    }
    return false;
  }

  async function signOut() {
    await authClient.signOut({
      fetchOptions: {
        onSuccess: () => {
          if (typeof window !== "undefined") {
            window.location.replace("/admin/login");
          }
        },
      },
    });
  }

  return {
    sessionExpired,
    markSessionExpired,
    clearSessionExpired,
    handleUnauthorized,
    signOut,
  };
}

/** Load `/api/public/site` once during SSR/hydration and configure base document `<head>`. */
export async function useAdminShellBootstrap(
  options: { editorPreview?: MaybeRefOrGetter<boolean> } = {},
) {
  const { site, locale, theme, resolvedTheme, hydrateFromPageData } = useAdminLocale();
  const headers = useRequestHeaders(["cookie"]);
  const { data } = await useAsyncData<PageData>("penria:public:site", () =>
    $fetch<PageData>("/api/public/site", { headers }),
  );

  if (data.value) {
    hydrateFromPageData(data.value);
  }

  const favicon = computed(() => site.value.head.favicon || "/favicon.svg");
  const isSvgFavicon = computed(
    () =>
      favicon.value.startsWith("data:image/svg+xml") || /\.svg(?:[?#].*)?$/i.test(favicon.value),
  );

  useHead(() => {
    const isEditorPreview = Boolean(toValue(options.editorPreview));
    const fontLinks = getFontStylesheetLinks(site.value.fonts).map((link) => ({
      rel: link.rel,
      href: link.href,
      "data-penria-font-slot": link["data-penria-font-slot"],
    }));
    const fontVars = buildFontCssVars(site.value.fonts);
    const htmlStyle = Object.entries(fontVars)
      .map(([k, v]) => `${k}: ${v}`)
      .join("; ");

    return {
      htmlAttrs: {
        lang: locale.value,
        "data-theme-pref": theme.value,
        "data-theme": resolvedTheme.value,
        class: resolvedTheme.value === "dark" ? "dark" : undefined,
        style: htmlStyle || undefined,
      },
      bodyAttrs: isEditorPreview
        ? {
            "data-diagram-source": t(locale.value, "diagramSource"),
            "data-diagram-view": t(locale.value, "diagramView"),
          }
        : {},
      meta: [
        { name: "robots", content: "noindex, nofollow" },
        { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      ],
      link: [
        {
          rel: "icon",
          href: favicon.value,
          type: isSvgFavicon.value ? "image/svg+xml" : undefined,
        },
        ...fontLinks,
      ],
      script: [{ key: "penria-theme-boot", innerHTML: THEME_BOOT_SCRIPT }],
    };
  });

  return { pageData: data };
}
