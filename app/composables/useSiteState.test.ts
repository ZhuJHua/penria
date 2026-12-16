import { afterEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { DEFAULT_PUBLIC_SITE, type PageData } from "#shared/lib/site";
import { DARK_MEDIA_QUERY } from "#shared/lib/theme";
import { useEditorLocale } from "~/components/editor/editor-helpers";
import { useSiteHead } from "./useSiteHead";
import { usePublicSite, useSiteData, useSiteState } from "./useSiteState";
import { useToast } from "./useToast";

function stubNuxtState() {
  const state = new Map<string, ReturnType<typeof ref>>();
  vi.stubGlobal("useState", (key: string, init: () => unknown) => {
    if (!state.has(key)) state.set(key, ref(init()));
    return state.get(key);
  });
  return state;
}

afterEach(() => vi.unstubAllGlobals());

describe("useSiteState & useSiteHead", () => {
  it("loads minimal site data with ?nav=0 via useRequestFetch and shares hydrated locale with editors", async () => {
    stubNuxtState();
    const head = vi.fn();
    const requestFetch = vi.fn();
    const dataRef = ref<PageData | null>(null);
    let capturedKey = "";
    let fetcher: (() => unknown) | undefined;

    vi.stubGlobal("useHead", head);
    vi.stubGlobal("useRequestFetch", () => requestFetch);
    vi.stubGlobal("useAsyncData", (key: string, fn: () => unknown) => {
      capturedKey = key;
      fetcher = fn;
      return { data: dataRef, refresh: vi.fn() };
    });

    const editorPreview = ref(true);
    useSiteHead({ mode: "admin", editorPreview });
    expect(head).toHaveBeenCalledOnce();

    useSiteData({ nav: false });
    expect(capturedKey).toBe("penria:site:minimal");
    fetcher?.();
    expect(requestFetch).toHaveBeenCalledWith("/api/public/site", { query: { nav: "0" } });

    const editorLocale = useEditorLocale();
    dataRef.value = {
      site: DEFAULT_PUBLIC_SITE,
      locale: "en",
      theme: "dark",
      setupRequired: false,
      baseUrl: "https://example.com",
    };

    const headResult = head.mock.calls[0]![0]();
    expect(headResult.htmlAttrs.lang).toBe("en");
    expect(headResult.htmlAttrs["data-theme-pref"]).toBe("dark");
    expect(headResult.htmlAttrs["data-theme"]).toBe("dark");
    expect(headResult.htmlAttrs.class).toBe("dark");
    expect(headResult.bodyAttrs).toEqual({
      "data-diagram-source": "Source",
      "data-diagram-view": "Diagram",
    });
    expect(headResult.meta).toEqual([
      { key: "robots", name: "robots", content: "noindex, nofollow" },
    ]);
    expect(headResult.link.some((item: { rel: string }) => item.rel === "alternate")).toBe(false);
    expect("script" in headResult).toBe(false);

    expect(editorLocale.value).toBe("en");
    useSiteState().toggleLocale();
    expect(editorLocale.value).toBe("zh-CN");
    expect(head.mock.calls[0]![0]().htmlAttrs.lang).toBe("zh-CN");
  });

  it("loads full navigation on public routes and preserves navigation across minimal hydrations", () => {
    stubNuxtState();
    const head = vi.fn();
    const requestFetch = vi.fn();
    const dataRef = ref<PageData | null>(null);
    let capturedKey = "";
    let fetcher: (() => unknown) | undefined;

    vi.stubGlobal("useHead", head);
    vi.stubGlobal("useRequestFetch", () => requestFetch);
    vi.stubGlobal("useAsyncData", (key: string, fn: () => unknown) => {
      capturedKey = key;
      fetcher = fn;
      return { data: dataRef, refresh: vi.fn() };
    });

    useSiteHead({ mode: "public" });
    const publicSite = usePublicSite();
    expect(capturedKey).toBe("penria:site");
    fetcher?.();
    expect(requestFetch).toHaveBeenCalledWith("/api/public/site");

    dataRef.value = {
      site: {
        ...DEFAULT_PUBLIC_SITE,
        title: "Penria Journal",
        head: {
          ...DEFAULT_PUBLIC_SITE.head,
          verification: { google: "g-token", bing: "", baidu: "" },
        },
      },
      navigation: {
        admin: true,
        moments: true,
        pages: [{ slug: "links", title: "Links" }],
      },
      locale: "en",
      theme: "system",
      setupRequired: false,
      baseUrl: "https://penria.example",
    };

    expect(publicSite.navigation.value).toEqual({
      admin: true,
      moments: true,
      pages: [{ slug: "links", title: "Links" }],
    });
    expect(publicSite.baseUrl.value).toBe("https://penria.example");

    const headResult = head.mock.calls[0]![0]();
    expect(headResult.meta).toContainEqual({
      key: "google-site-verification",
      name: "google-site-verification",
      content: "g-token",
    });
    expect(headResult.meta.some((m: { name: string }) => m.name === "robots")).toBe(false);
    expect(headResult.link.map((l: { key: string }) => l.key)).toEqual(
      expect.arrayContaining(["favicon", "rss-feed", "atom-feed"]),
    );

    // Subsequent admin/setup hydration (?nav=0 -> navigation: undefined) must not clear loaded nav.
    publicSite.hydrate({
      site: DEFAULT_PUBLIC_SITE,
      locale: "zh-CN",
      theme: "light",
      setupRequired: false,
      baseUrl: "https://penria.example",
    });
    expect(publicSite.navigation.value.pages).toEqual([{ slug: "links", title: "Links" }]);
    // Existing user/session locale and theme stay intact once seeded.
    expect(publicSite.locale.value).toBe("en");
    expect(publicSite.theme.value).toBe("system");
  });

  it("cycles theme preferences and manages toast lifecycle", () => {
    stubNuxtState();
    const state = useSiteState();
    expect(state.theme.value).toBe("system");
    state.cycleTheme();
    expect(state.theme.value).toBe("light");
    state.cycleTheme();
    expect(state.theme.value).toBe("dark");
    state.cycleTheme();
    expect(state.theme.value).toBe("system");

    const { toastItem, toast, dismissToast } = useToast();
    expect(toastItem.value).toBeNull();
    toast("Saved", "success");
    expect(toastItem.value).toMatchObject({ message: "Saved", tone: "success", leaving: false });
    dismissToast();
    expect(toastItem.value).toBeNull();
  });

  it("synchronously resolves dark system theme on client hydration before onMounted", () => {
    const state = stubNuxtState();
    // Simulate SSR payload hydrating penria:systemDark as false while OS prefers dark.
    state.set("penria:systemDark", ref(false));
    state.set("penria:theme", ref("system"));

    const matchMedia = vi.fn((query: string) => ({
      matches: query === DARK_MEDIA_QUERY,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal("window", { matchMedia });

    const head = vi.fn();
    vi.stubGlobal("useHead", head);

    useSiteHead({ mode: "public" });
    const siteState = useSiteState();

    expect(matchMedia).toHaveBeenCalledWith(DARK_MEDIA_QUERY);
    expect(siteState.theme.value).toBe("system");
    expect(siteState.systemDark.value).toBe(true);
    expect(siteState.resolvedTheme.value).toBe("dark");

    const headResult = head.mock.calls[0]![0]();
    expect(headResult.htmlAttrs["data-theme-pref"]).toBe("system");
    expect(headResult.htmlAttrs["data-theme"]).toBe("dark");
    expect(headResult.htmlAttrs.class).toBe("dark");

    // Explicit light preference still overrides dark OS.
    siteState.setTheme("light");
    expect(siteState.resolvedTheme.value).toBe("light");
    expect(head.mock.calls[0]![0]().htmlAttrs["data-theme"]).toBe("light");
    expect(head.mock.calls[0]![0]().htmlAttrs.class).toBeUndefined();
  });

  it("initializes systemDark from matchMedia on fresh client state before onMounted", () => {
    stubNuxtState();
    vi.stubGlobal("window", {
      matchMedia: (query: string) => ({
        matches: query === DARK_MEDIA_QUERY,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    });

    const siteState = useSiteState();
    expect(siteState.theme.value).toBe("system");
    expect(siteState.systemDark.value).toBe(true);
    expect(siteState.resolvedTheme.value).toBe("dark");
  });

  it("emits data-code-theme and public analytics script without leaking analytics into admin", () => {
    stubNuxtState();
    const head = vi.fn();
    vi.stubGlobal("useHead", head);

    const state = useSiteState();
    state.hydrate({
      site: {
        ...DEFAULT_PUBLIC_SITE,
        codeTheme: "github",
        head: {
          analytics: {
            scriptUrl: "https://stats.example.com/script.js",
            websiteId: "site-123",
            domains: "blog.example.com",
          },
        },
      },
      locale: "zh-CN",
      theme: "light",
      setupRequired: false,
      baseUrl: "https://blog.example.com",
    });

    useSiteHead({ mode: "public" });
    const publicHead = head.mock.calls[0]![0]();
    expect(publicHead.htmlAttrs["data-code-theme"]).toBe("github");
    expect(publicHead.script).toEqual([
      {
        key: "penria-analytics",
        src: "https://stats.example.com/script.js",
        defer: true,
        "data-website-id": "site-123",
        "data-domains": "blog.example.com",
      },
    ]);

    state.setCodeTheme("catppuccin");
    expect(head.mock.calls[0]![0]().htmlAttrs["data-code-theme"]).toBe("catppuccin");

    useSiteHead({ mode: "admin" });
    const adminHead = head.mock.calls[1]![0]();
    expect("script" in adminHead).toBe(false);
  });
});
