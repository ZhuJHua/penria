import { createPinia, type Pinia, setActivePinia } from "pinia";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ref, toRaw, unref } from "vue";
import { DEFAULT_PUBLIC_SITE, type PageData } from "#shared/lib/site";
import { DARK_MEDIA_QUERY } from "#shared/lib/theme";
import { useSiteHead } from "~/composables/useSiteHead";
import { SITE_MINIMAL_ONCE_KEY, SITE_ONCE_KEY, useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { signOutAdmin } from "~/utils/auth-client";

const { signOutMock } = vi.hoisted(() => ({ signOutMock: vi.fn() }));

vi.mock("better-auth/vue", () => ({
  createAuthClient: () => ({ signOut: signOutMock }),
}));

function unwrapReactive(value: unknown): unknown {
  const raw = toRaw(unref(value));
  if (raw instanceof Date || raw === null || typeof raw !== "object") return raw;
  if (Array.isArray(raw)) return raw.map(unwrapReactive);
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, unwrapReactive(v)]));
}

function hydratePiniaState(serverPinia: Pinia, clientPinia: Pinia) {
  clientPinia.state.value = structuredClone(
    unwrapReactive(serverPinia.state.value) as typeof serverPinia.state.value,
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  signOutMock.mockReset();
});

describe("useSiteStore & useSiteHead", () => {
  it("fetches minimal site data with ?nav=0 and updates admin head reactively", async () => {
    setActivePinia(createPinia());
    const head = vi.fn();
    const page: PageData = {
      site: DEFAULT_PUBLIC_SITE,
      locale: "en",
      theme: "dark",
      setupRequired: false,
      baseUrl: "https://example.com",
    };
    const requestFetch = vi.fn().mockResolvedValue(page);

    vi.stubGlobal("useHead", head);
    vi.stubGlobal("useRequestFetch", () => requestFetch);

    expect(SITE_ONCE_KEY).toBe("penria:site");
    expect(SITE_MINIMAL_ONCE_KEY).toBe("penria:site:minimal");

    const editorPreview = ref(true);
    useSiteHead({ mode: "admin", editorPreview });
    expect(head).toHaveBeenCalledOnce();

    const store = useSiteStore();
    await store.fetchSite(false);
    expect(requestFetch).toHaveBeenCalledWith("/api/public/site", { query: { nav: "0" } });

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

    expect(store.locale).toBe("en");
    store.toggleLocale();
    expect(store.locale).toBe("zh-CN");
    expect(head.mock.calls[0]![0]().htmlAttrs.lang).toBe("zh-CN");
  });

  it("fetches full navigation on public routes and preserves navigation and preferences across minimal applySiteData", async () => {
    setActivePinia(createPinia());
    const head = vi.fn();
    const fullPage: PageData = {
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
      sidebar: {
        categoryTree: [],
        tags: [],
        stats: { totalPosts: 7, totalComments: 3, latestActivityAt: "2026-01-01T00:00:00.000Z" },
      },
      locale: "en",
      theme: "system",
      setupRequired: false,
      baseUrl: "https://penria.example",
    };
    const requestFetch = vi.fn().mockResolvedValue(fullPage);

    vi.stubGlobal("useHead", head);
    vi.stubGlobal("useRequestFetch", () => requestFetch);

    useSiteHead({ mode: "public" });
    const store = useSiteStore();
    await store.fetchSite(true);
    expect(requestFetch).toHaveBeenCalledWith("/api/public/site");

    expect(store.navigation).toEqual({
      admin: true,
      moments: true,
      pages: [{ slug: "links", title: "Links" }],
    });
    expect(store.sidebar.stats.totalPosts).toBe(7);
    expect(store.baseUrl).toBe("https://penria.example");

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

    // Subsequent minimal payload (?nav=0 -> navigation/sidebar undefined) preserves nav, sidebar, and seeded prefs.
    store.applySiteData({
      site: DEFAULT_PUBLIC_SITE,
      locale: "zh-CN",
      theme: "light",
      setupRequired: false,
      baseUrl: "https://penria.example",
    });
    expect(store.navigation.pages).toEqual([{ slug: "links", title: "Links" }]);
    expect(store.sidebar.stats.totalPosts).toBe(7);
    expect(store.locale).toBe("en");
    expect(store.theme).toBe("system");
  });

  it("cycles theme preferences and emits codeTheme and public-only analytics tags", () => {
    setActivePinia(createPinia());
    const head = vi.fn();
    vi.stubGlobal("useHead", head);

    const store = useSiteStore();
    expect(store.theme).toBe("system");
    store.cycleTheme();
    expect(store.theme).toBe("light");
    store.cycleTheme();
    expect(store.theme).toBe("dark");
    store.cycleTheme();
    expect(store.theme).toBe("system");

    store.applySiteData({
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

    store.setCodeTheme("catppuccin");
    expect(head.mock.calls[0]![0]().htmlAttrs["data-code-theme"]).toBe("catppuccin");

    useSiteHead({ mode: "admin" });
    const adminHead = head.mock.calls[1]![0]();
    expect("script" in adminHead).toBe(false);
  });

  it("hydrates SSR Pinia state on client while keeping skipHydrate(systemDark) synchronized with OS preference", () => {
    vi.useFakeTimers();
    const serverTime = new Date("2026-06-15T12:30:00.000Z");
    vi.setSystemTime(serverTime);

    // 1. Server render phase (no window -> systemDark is false; referenceTime stays null until requested)
    const serverPinia = createPinia();
    setActivePinia(serverPinia);
    const serverStore = useSiteStore(serverPinia);
    expect(serverStore.referenceTime).toBeNull();
    expect(serverStore.ensureReferenceTime().getTime()).toBe(serverTime.getTime());
    vi.advanceTimersByTime(60_000);
    expect(serverStore.ensureReferenceTime().getTime()).toBe(serverTime.getTime());
    serverStore.applySiteData({
      site: { ...DEFAULT_PUBLIC_SITE, title: "Hydrated Site" },
      locale: "en",
      theme: "system",
      setupRequired: false,
      baseUrl: "https://ssr.example",
    });
    expect(serverStore.systemDark).toBe(false);

    // 2. Client hydration phase (OS prefers dark synchronously before onMounted)
    const matchMedia = vi.fn((query: string) => ({
      matches: query === DARK_MEDIA_QUERY,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal("window", { matchMedia });
    const head = vi.fn();
    vi.stubGlobal("useHead", head);

    const clientPinia = createPinia();
    hydratePiniaState(serverPinia, clientPinia);
    setActivePinia(clientPinia);

    useSiteHead({ mode: "public" });
    const clientStore = useSiteStore(clientPinia);

    expect(matchMedia).toHaveBeenCalledWith(DARK_MEDIA_QUERY);
    expect(clientStore.site.title).toBe("Hydrated Site");
    expect(clientStore.localeState).toBe("en");
    expect(clientStore.themeState).toBe("system");
    expect(clientStore.referenceTime).toBeInstanceOf(Date);
    expect(clientStore.referenceTime?.getTime()).toBe(serverTime.getTime());
    expect(clientStore.ensureReferenceTime().getTime()).toBe(serverTime.getTime());
    expect(clientStore.systemDark).toBe(true);
    expect(clientStore.resolvedTheme).toBe("dark");

    const headResult = head.mock.calls[0]![0]();
    expect(headResult.htmlAttrs["data-theme-pref"]).toBe("system");
    expect(headResult.htmlAttrs["data-theme"]).toBe("dark");
    expect(headResult.htmlAttrs.class).toBe("dark");

    // Explicit light theme overrides dark OS preference.
    clientStore.setTheme("light");
    expect(clientStore.resolvedTheme).toBe("light");
    expect(head.mock.calls[0]![0]().htmlAttrs["data-theme"]).toBe("light");
    expect(head.mock.calls[0]![0]().htmlAttrs.class).toBeUndefined();

    // Server Pinia instance remains isolated from client mutations.
    expect(serverStore.themeState).toBe("system");
    expect(serverStore.systemDark).toBe(false);
  });

  it("isolates state across separate Pinia instances", () => {
    const piniaA = createPinia();
    const piniaB = createPinia();

    const storeA = useSiteStore(piniaA);
    const storeB = useSiteStore(piniaB);

    storeA.setLocale("en");
    storeA.setTheme("dark");
    storeA.site = { ...DEFAULT_PUBLIC_SITE, title: "Site A" };

    expect(storeB.localeState).toBeNull();
    expect(storeB.themeState).toBeNull();
    expect(storeB.site.title).toBe(DEFAULT_PUBLIC_SITE.title);
  });

  it("rethrows a fatal Nuxt error from fetchSite preserving statusCode when requestFetch fails", async () => {
    setActivePinia(createPinia());
    const requestFetch = vi
      .fn()
      .mockRejectedValueOnce({ statusCode: 502, statusMessage: "Bad Gateway" })
      .mockRejectedValueOnce(new Error("offline"));
    const createErrorMock = vi.fn((input: Record<string, unknown>) =>
      Object.assign(new Error(String(input.statusMessage ?? "error")), input),
    );

    vi.stubGlobal("useRequestFetch", () => requestFetch);
    vi.stubGlobal("createError", createErrorMock);

    const store = useSiteStore();
    await expect(store.fetchSite(true)).rejects.toMatchObject({
      statusCode: 502,
      statusMessage: "Bad Gateway",
      fatal: true,
    });
    expect(createErrorMock).toHaveBeenCalledWith({
      statusCode: 502,
      statusMessage: "Bad Gateway",
      fatal: true,
    });

    await expect(store.fetchSite(false)).rejects.toMatchObject({
      statusCode: 503,
      fatal: true,
    });
    expect(createErrorMock).toHaveBeenLastCalledWith({
      statusCode: 503,
      statusMessage: undefined,
      fatal: true,
    });
  });

  it("hydrates seasonal motif state, freezes auto resolution across SSR/CSR midnight, and emits data-motif only on public routes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-23T15:59:59.000Z"));

    const serverPinia = createPinia();
    setActivePinia(serverPinia);
    const serverStore = useSiteStore(serverPinia);
    serverStore.ensureReferenceTime();
    expect(serverStore.effectiveMotif).toBeNull();

    // Clock crosses UTC+8 midnight into Christmas before client hydration; frozen referenceTime keeps SSR/CSR aligned.
    vi.setSystemTime(new Date("2026-12-23T16:00:05.000Z"));
    const clientPinia = createPinia();
    hydratePiniaState(serverPinia, clientPinia);
    setActivePinia(clientPinia);
    const store = useSiteStore(clientPinia);
    expect(store.effectiveMotif).toBeNull();

    // Post-hydration clock rollover updates effectiveMotif for both auto windows and manual end dates.
    store.refreshReferenceTime();
    expect(store.effectiveMotif).toBe("christmas");

    const head = vi.fn();
    vi.stubGlobal("useHead", head);

    store.applySiteData({
      site: {
        ...DEFAULT_PUBLIC_SITE,
        motif: {
          mode: "manual",
          motif: "dragon-boat",
          density: "festive",
          greeting: "",
          expiresAt: "2026-12-24",
        },
      },
      locale: "zh-CN",
      theme: "light",
      setupRequired: false,
      baseUrl: "https://blog.example.com",
    });

    expect(store.effectiveMotif).toBe("dragon-boat");
    expect(store.motifDensity).toBe("festive");
    expect(store.motifGreeting).toBe("端午安康");

    useSiteHead({ mode: "public" });
    useSiteHead({ mode: "admin" });
    useSiteHead({ mode: "public", noIndex: true, motif: false });

    const publicHead = head.mock.calls[0]![0]();
    expect(publicHead.htmlAttrs["data-motif"]).toBe("dragon-boat");
    expect(publicHead.htmlAttrs.style).toBe("--motif-primary:var(--jade11)");

    const adminHead = head.mock.calls[1]![0]();
    expect(adminHead.htmlAttrs["data-motif"]).toBeUndefined();
    expect(adminHead.htmlAttrs.style).toBeUndefined();

    const errorHead = head.mock.calls[2]![0]();
    expect(errorHead.htmlAttrs["data-motif"]).toBeUndefined();
    expect(errorHead.htmlAttrs.style).toBeUndefined();

    // Passing manual expiresAt after refreshReferenceTime deactivates the motif cleanly.
    vi.setSystemTime(new Date("2026-12-24T16:00:01.000Z"));
    store.refreshReferenceTime();
    expect(store.effectiveMotif).toBeNull();

    // Custom greeting overrides default and setSiteMotif resets dismissed state
    store.motifGreetingDismissed = true;
    store.setSiteMotif({
      ...store.site.motif,
      expiresAt: "",
      greeting: "夏日清和",
    });
    expect(store.motifGreeting).toBe("夏日清和");
    expect(store.motifGreetingDismissed).toBe(false);

    store.setSiteMotif({
      ...store.site.motif,
      mode: "off",
    });
    expect(store.effectiveMotif).toBeNull();
    expect(store.motifGreeting).toBe("");
    expect(head.mock.calls[0]![0]().htmlAttrs["data-motif"]).toBeUndefined();
    expect(head.mock.calls[0]![0]().htmlAttrs.style).toBeUndefined();
  });
});

describe("useToastStore", () => {
  it("manages toast lifecycle, auto-dismiss/exit timers, scope cleanup, and multi-instance isolation", () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });

    const piniaA = createPinia();
    const piniaB = createPinia();
    const toastA = useToastStore(piniaA);
    const toastB = useToastStore(piniaB);

    expect(toastA.toastItem).toBeNull();
    toastA.toast("Saved", "success");
    expect(toastA.toastItem).toEqual({ id: 1, message: "Saved", tone: "success", leaving: false });
    expect(toastB.toastItem).toBeNull();

    // Auto-dismiss triggers leaving at 3200ms and removes at +160ms.
    vi.advanceTimersByTime(3199);
    expect(toastA.toastItem?.leaving).toBe(false);
    vi.advanceTimersByTime(1);
    expect(toastA.toastItem).toEqual({ id: 1, message: "Saved", tone: "success", leaving: true });
    vi.advanceTimersByTime(160);
    expect(toastA.toastItem).toBeNull();

    // Error toast uses 6000ms duration; independent instance B keeps its own sequence & timers.
    toastA.toast("Failed", "error");
    toastB.toast("Info B", "info");
    expect(toastA.toastItem).toEqual({ id: 2, message: "Failed", tone: "error", leaving: false });
    expect(toastB.toastItem).toEqual({ id: 1, message: "Info B", tone: "info", leaving: false });

    vi.advanceTimersByTime(3200);
    expect(toastA.toastItem?.leaving).toBe(false);
    expect(toastB.toastItem?.leaving).toBe(true);
    vi.advanceTimersByTime(160);
    expect(toastB.toastItem).toBeNull();
    expect(toastA.toastItem?.leaving).toBe(false);

    // Disposing the store scope clears pending timers cleanly.
    clearTimeoutSpy.mockClear();
    toastA.$dispose();
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(toastA.toastItem?.leaving).toBe(false);
  });

  it("clears toast immediately on dismissToast when window is unavailable (SSR/Node)", () => {
    setActivePinia(createPinia());
    const store = useToastStore();
    store.toast("Done", "info");
    expect(store.toastItem).toMatchObject({ message: "Done", tone: "info", leaving: false });
    store.dismissToast();
    expect(store.toastItem).toBeNull();
  });
});

describe("signOutAdmin", () => {
  it("calls authClient.signOut and redirects to /admin/login on success", async () => {
    const replace = vi.fn();
    vi.stubGlobal("window", { location: { replace } });

    signOutMock.mockImplementationOnce(async (options) => {
      await options?.fetchOptions?.onSuccess?.();
    });

    await signOutAdmin();

    expect(signOutMock).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledWith("/admin/login");
  });
});
