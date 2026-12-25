import { afterEach, describe, expect, it, vi } from "vitest";

interface StubRoute {
  path: string;
  fullPath: string;
  matched: unknown[];
}

function makeRoute(fullPath: string, matchedCount = 1): StubRoute {
  const path = fullPath.split(/[?#]/, 1)[0] || "/";
  return {
    path,
    fullPath,
    matched: Array.from({ length: matchedCount }, () => ({})),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("document-zones.global middleware", () => {
  it("forces full-document navigation across security zones while keeping same-zone SPA navigation fast", async () => {
    let isHydrating = false;
    const navigateTo = vi.fn((to: string, opts?: { external?: boolean }) => ({ to, opts }));
    vi.stubGlobal("defineNuxtRouteMiddleware", <T>(fn: T) => fn);
    vi.stubGlobal("useNuxtApp", () => ({ isHydrating }));
    vi.stubGlobal("navigateTo", navigateTo);

    const { default: middleware } = await import("./document-zones.global");
    const run = middleware as unknown as (to: StubRoute, from: StubRoute) => unknown;

    // Initial hydration or unmatched START_LOCATION never triggers a reload loop.
    isHydrating = true;
    expect(run(makeRoute("/admin"), makeRoute("/", 0))).toBeUndefined();
    isHydrating = false;
    expect(run(makeRoute("/admin"), makeRoute("/", 0))).toBeUndefined();
    expect(navigateTo).not.toHaveBeenCalled();

    // Intra-zone transitions stay in Vue Router SPA mode.
    expect(run(makeRoute("/posts/hello"), makeRoute("/"))).toBeUndefined();
    expect(run(makeRoute("/admin/pages/new"), makeRoute("/admin"))).toBeUndefined();
    expect(navigateTo).not.toHaveBeenCalled();

    // Cross-zone transitions force an external HTTP request so Nitro runs pageRedirect + CSP.
    run(makeRoute("/admin"), makeRoute("/"));
    expect(navigateTo).toHaveBeenLastCalledWith("/admin", { external: true });

    run(makeRoute("/admin/posts/abc?preview=draft"), makeRoute("/posts/hello?preview=draft"));
    expect(navigateTo).toHaveBeenLastCalledWith("/admin/posts/abc?preview=draft", {
      external: true,
    });

    run(makeRoute("/admin"), makeRoute("/setup"));
    expect(navigateTo).toHaveBeenLastCalledWith("/admin", { external: true });

    run(makeRoute("/admin/login?redirect=%2Fadmin"), makeRoute("/admin"));
    expect(navigateTo).toHaveBeenLastCalledWith("/admin/login?redirect=%2Fadmin", {
      external: true,
    });
  });
});
