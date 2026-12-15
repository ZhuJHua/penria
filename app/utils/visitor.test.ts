import { expect, it, vi } from "vitest";

it("waits for the first view cookie before loading visitor state", async () => {
  vi.resetModules();
  const { fetchVisitor, recordArticleView } = await import("./visitor");
  const pending = Promise.withResolvers<void>();
  let cookie: string | undefined;
  let issued = 0;
  const request = vi.fn(async (url: string) => {
    const identity = cookie ?? String(++issued);
    if (url.endsWith("/view")) await pending.promise;
    cookie = identity;
    return Response.json({ liked: identity === "1" });
  });
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("fetch", request);
  try {
    const view = recordArticleView("post");
    const mine = fetchVisitor("post", "post");
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(1);
    pending.resolve();
    await view;
    expect(await mine).toEqual({ liked: true });
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      "/api/posts/post/view",
      "/api/posts/post/comments/mine",
    ]);
    expect(issued).toBe(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("does not run concurrent cookie initialization when the Web Lock times out", async () => {
  vi.useFakeTimers();
  vi.resetModules();
  const { fetchVisitor } = await import("./visitor");
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("navigator", {
    locks: {
      request: (_name: string, opts: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          opts.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    },
  });
  try {
    const minePromise = fetchVisitor("page-1", "page");
    await vi.advanceTimersByTimeAsync(8_500);
    expect(await minePromise).toBeNull();
    expect(request).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("does not break engagement bootstrap and retries after view recording throws synchronously", async () => {
  vi.resetModules();
  const { fetchVisitor, recordArticleView } = await import("./visitor");
  let viewCalls = 0;
  const request = vi.fn((url: string) => {
    if (url.endsWith("/view")) {
      viewCalls++;
      if (viewCalls === 1) throw new Error("network unavailable");
      return Promise.resolve(Response.json({ counted: true }));
    }
    return Promise.resolve(Response.json({ liked: false, formToken: "tok" }));
  });
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("fetch", request);
  try {
    await expect(recordArticleView("post-2")).resolves.toBeUndefined();
    expect(await fetchVisitor("post-2", "post")).toEqual({ liked: false, formToken: "tok" });
    expect(viewCalls).toBe(2);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("records each post on SPA navigation and shares its view with visitor bootstrap", async () => {
  vi.resetModules();
  const { fetchVisitor, recordArticleView } = await import("./visitor");
  const request = vi.fn(async (_url: string) => Response.json({}));
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("fetch", request);
  try {
    for (const id of ["a", "b"]) {
      await Promise.all([recordArticleView(id), fetchVisitor(id, "post")]);
    }
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      "/api/posts/a/view",
      "/api/posts/a/comments/mine",
      "/api/posts/b/view",
      "/api/posts/b/comments/mine",
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});
