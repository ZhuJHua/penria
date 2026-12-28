import { describe, expect, it, vi } from "vitest";
import {
  dropNavigationRequest,
  postRequest,
  resolvePublicRequest,
  startNavigationRequest,
  takeNavigationRequest,
} from "./public-request";

describe("resolvePublicRequest", () => {
  it.each([
    ["index", {}, {}, "public-home-1", "/api/public/home"],
    ["index", {}, { page: "3" }, "public-home-3", "/api/public/home"],
    ["archives", {}, {}, "public-archives", "/api/public/archives"],
    ["moments", {}, { tag: "a", page: "2" }, "public-moments-a-2", "/api/public/moments"],
    [
      "posts-slug",
      { slug: "你好" },
      {},
      "public-post-你好",
      "/api/public/posts/%E4%BD%A0%E5%A5%BD",
    ],
    ["slug", { slug: "about" }, {}, "public-page-about", "/api/public/pages/about"],
    ["tags-slug", { slug: "vue" }, {}, "public-tag-vue", "/api/public/tags/vue"],
    ["categories-slug", { slug: "web" }, {}, "public-category-web", "/api/public/categories/web"],
  ])("maps %s", (name, params, query, key, url) => {
    expect(resolvePublicRequest({ name, params, query } as never)).toMatchObject({ key, url });
  });

  it("leaves previews and non-public routes to the page", () => {
    const params = { slug: "a" };
    for (const name of ["posts-slug", "slug"]) {
      expect(
        resolvePublicRequest({ name, params, query: { preview: "draft" } } as never),
      ).toBeUndefined();
    }
    expect(resolvePublicRequest({ name: "admin", params: {}, query: {} } as never)).toBeUndefined();
  });
});

describe("navigation request", () => {
  it("is shared by repeated clicks and handed over once", async () => {
    const fetcher = vi.fn().mockResolvedValue("a");
    startNavigationRequest(postRequest("a"), fetcher);
    startNavigationRequest(postRequest("a"), fetcher);
    expect(fetcher).toHaveBeenCalledOnce();

    expect(takeNavigationRequest("public-post-b")).toBeUndefined();
    await expect(takeNavigationRequest("public-post-a")).resolves.toBe("a");
    expect(takeNavigationRequest("public-post-a")).toBeUndefined();
  });

  it("hands failures over instead of requesting again", async () => {
    startNavigationRequest(postRequest("a"), () => Promise.reject(new Error("404")));
    await expect(takeNavigationRequest("public-post-a")).rejects.toThrow("404");
  });

  it("starts afresh after a cancelled navigation left a failure behind", async () => {
    startNavigationRequest(postRequest("a"), () => Promise.reject(new Error("502")))?.catch(
      () => {},
    );
    dropNavigationRequest();
    await expect(
      startNavigationRequest(postRequest("a"), () => Promise.resolve("a")),
    ).resolves.toBe("a");
    dropNavigationRequest();
  });

  it("drops the previous request when another navigation starts", () => {
    startNavigationRequest(postRequest("a"), () => Promise.resolve("a"));
    startNavigationRequest(undefined, () => Promise.resolve());
    expect(takeNavigationRequest("public-post-a")).toBeUndefined();
  });
});
