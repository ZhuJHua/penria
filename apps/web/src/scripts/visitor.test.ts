import { expect, it, vi } from "vitest";
import { fetchVisitor, recordArticleView } from "./visitor";

it("waits for the first view cookie before loading visitor state", async () => {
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
