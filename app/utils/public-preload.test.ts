import { describe, expect, it, vi } from "vitest";
import {
  createPublicPreloader,
  type PublicPreloadTarget,
  resolvePublicPreloadTarget,
} from "./public-preload";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("resolvePublicPreloadTarget", () => {
  it("resolves every public page route to its exact payload key and API endpoint", () => {
    expect(resolvePublicPreloadTarget({ name: "index", params: {}, query: {} })).toEqual({
      key: "public-home-1",
      url: "/api/public/home",
    });
    expect(resolvePublicPreloadTarget({ name: "index", params: {}, query: { page: "3" } })).toEqual(
      {
        key: "public-home-3",
        url: "/api/public/home",
        query: { page: 3 },
      },
    );
    expect(
      resolvePublicPreloadTarget({
        name: "posts-slug",
        params: { slug: "hello world" },
        query: {},
      }),
    ).toEqual({
      key: "public-post-hello world",
      url: "/api/public/posts/hello%20world",
    });
    expect(resolvePublicPreloadTarget({ name: "archives", params: {}, query: {} })).toEqual({
      key: "public-archives",
      url: "/api/public/archives",
    });
    expect(
      resolvePublicPreloadTarget({
        name: "categories-slug",
        params: { slug: "notes" },
        query: {},
      }),
    ).toEqual({
      key: "public-category-notes",
      url: "/api/public/categories/notes",
    });
    expect(
      resolvePublicPreloadTarget({ name: "tags-slug", params: { slug: "vue" }, query: {} }),
    ).toEqual({
      key: "public-tag-vue",
      url: "/api/public/tags/vue",
    });
    expect(
      resolvePublicPreloadTarget({
        name: "moments",
        params: {},
        query: { tag: "life", page: "2" },
      }),
    ).toEqual({
      key: "public-moments-life-2",
      url: "/api/public/moments",
      query: { tag: "life", page: "2" },
    });
    expect(
      resolvePublicPreloadTarget({ name: "slug", params: { slug: "about" }, query: {} }),
    ).toEqual({
      key: "public-page-about",
      url: "/api/public/pages/about",
    });
  });

  it("skips previews, rss, admin, setup, and unknown routes", () => {
    expect(
      resolvePublicPreloadTarget({
        name: "posts-slug",
        params: { slug: "a" },
        query: { preview: "draft" },
      }),
    ).toBeNull();
    expect(
      resolvePublicPreloadTarget({
        name: "slug",
        params: { slug: "about" },
        query: { preview: "draft" },
      }),
    ).toBeNull();
    expect(resolvePublicPreloadTarget({ name: "rss", params: {}, query: {} })).toBeNull();
    expect(resolvePublicPreloadTarget({ name: "admin", params: {}, query: {} })).toBeNull();
    expect(resolvePublicPreloadTarget({ name: "setup", params: {}, query: {} })).toBeNull();
  });
});

describe("createPublicPreloader", () => {
  const postTarget = (slug: string): PublicPreloadTarget => ({
    key: `public-post-${slug}`,
    url: `/api/public/posts/${slug}`,
  });

  it("deduplicates in-flight prefetch and navigation onto one request", async () => {
    const payload = new Map<string, unknown>();
    const gate = deferred<{ title: string }>();
    const fetcher = vi.fn(() => gate.promise);
    const onPayloadReady = vi.fn();
    const preloader = createPublicPreloader({
      fetcher,
      hasPayload: (k) => payload.has(k),
      setPayload: (k, v) => payload.set(k, v),
      deletePayload: (k) => payload.delete(k),
      onPayloadReady,
    });

    const p1 = preloader.prefetch(postTarget("a"));
    const p2 = preloader.preloadForNavigation(postTarget("a"));
    expect(fetcher).toHaveBeenCalledTimes(1);

    gate.resolve({ title: "A" });
    await Promise.all([p1, p2]);
    expect(payload.get("public-post-a")).toEqual({ title: "A" });
    expect(onPayloadReady).toHaveBeenCalledTimes(1);

    // Subsequent navigation hits fresh cache without re-fetching.
    await preloader.preloadForNavigation(postTarget("a"));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("caps prefetch concurrency, drops oldest queued intents on overflow, and promotes clicked routes", async () => {
    const payload = new Map<string, unknown>();
    const gates = new Map<string, ReturnType<typeof deferred<unknown>>>();
    const fetcher = vi.fn((url: string) => {
      const g = deferred<unknown>();
      gates.set(url, g);
      return g.promise;
    });

    const preloader = createPublicPreloader({
      fetcher,
      hasPayload: (k) => payload.has(k),
      setPayload: (k, v) => payload.set(k, v),
      deletePayload: (k) => payload.delete(k),
      maxConcurrent: 2,
      maxQueue: 2,
    });

    const pA = preloader.prefetch(postTarget("a"));
    const pB = preloader.prefetch(postTarget("b"));
    const pC = preloader.prefetch(postTarget("c"));
    const pD = preloader.prefetch(postTarget("d"));
    const pE = preloader.prefetch(postTarget("e")); // Drops queued "c" (maxQueue=2 keeps "d", "e").

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual([
      "/api/public/posts/a",
      "/api/public/posts/b",
    ]);

    // Clicking queued "e" promotes it immediately even while "a" and "b" are still running.
    const navE = preloader.preloadForNavigation(postTarget("e"));
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls[2]?.[0]).toBe("/api/public/posts/e");

    gates.get("/api/public/posts/e")!.resolve({ id: "e" });
    await Promise.all([navE, pE]);
    expect(payload.get("public-post-e")).toEqual({ id: "e" });

    // Completing "a" drains "d" (not dropped "c").
    gates.get("/api/public/posts/a")!.resolve({ id: "a" });
    await pA;
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(fetcher.mock.calls[3]?.[0]).toBe("/api/public/posts/d");

    gates.get("/api/public/posts/b")!.resolve({ id: "b" });
    gates.get("/api/public/posts/d")!.resolve({ id: "d" });
    await Promise.all([pB, pC, pD]);
    expect(payload.has("public-post-c")).toBe(false);
    expect(payload.get("public-post-d")).toEqual({ id: "d" });
  });

  it("evicts oldest unpinned entries past maxCacheEntries and refreshes expired entries after ttlMs", async () => {
    const payload = new Map<string, unknown>();
    let clock = 1000;
    const fetcher = vi.fn(async (url: string) => ({ url, at: clock }));
    const preloader = createPublicPreloader({
      fetcher,
      hasPayload: (k) => payload.has(k),
      setPayload: (k, v) => payload.set(k, v),
      deletePayload: (k) => payload.delete(k),
      maxCacheEntries: 2,
      ttlMs: 500,
      now: () => clock,
    });

    await preloader.preloadForNavigation(postTarget("a"));
    preloader.markVisited("public-post-a"); // Pinned so "a" is never evicted.
    await preloader.prefetch(postTarget("b"));
    await preloader.prefetch(postTarget("c"));

    // Limit is 2 and "a" is pinned, so "b" is evicted while "a" and "c" stay.
    expect(payload.has("public-post-a")).toBe(true);
    expect(payload.has("public-post-b")).toBe(false);
    expect(payload.has("public-post-c")).toBe(true);

    // Advance past TTL: prefetch refreshes "c".
    clock += 600;
    await preloader.prefetch(postTarget("c"));
    expect(payload.get("public-post-c")).toEqual({ url: "/api/public/posts/c", at: 1600 });
  });

  it("does not cache failed fetches", async () => {
    const payload = new Map<string, unknown>();
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error("404"))
      .mockResolvedValueOnce({ ok: 1 });
    const preloader = createPublicPreloader({
      fetcher,
      hasPayload: (k) => payload.has(k),
      setPayload: (k, v) => payload.set(k, v),
      deletePayload: (k) => payload.delete(k),
    });

    await preloader.preloadForNavigation(postTarget("missing"));
    expect(payload.has("public-post-missing")).toBe(false);

    await preloader.preloadForNavigation(postTarget("missing"));
    expect(payload.get("public-post-missing")).toEqual({ ok: 1 });
  });
});
