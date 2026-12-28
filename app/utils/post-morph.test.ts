import { describe, expect, it } from "vitest";
import { resolveMorphingPostSlug } from "./post-morph";

const list = { path: "/", params: {} };
const page = (path: string) => ({ path, params: {} });
const post = (slug: string) => ({ path: `/posts/${slug}`, params: { slug } });

describe("resolveMorphingPostSlug", () => {
  it("shares the title when entering or leaving a post", () => {
    expect(resolveMorphingPostSlug(post("a"), list)).toBe("a");
    expect(resolveMorphingPostSlug(list, post("a"))).toBe("a");
  });

  it("covers every page that lists post titles", () => {
    for (const path of ["/", "/archives", "/categories/notes", "/tags/reading"]) {
      expect(resolveMorphingPostSlug(page(path), post("a"))).toBe("a");
    }
  });

  it("shares nothing with pages that do not list post titles", () => {
    for (const path of ["/moments", "/rss", "/about"]) {
      expect(resolveMorphingPostSlug(page(path), post("a"))).toBeNull();
      expect(resolveMorphingPostSlug(post("a"), page(path))).toBeNull();
    }
  });

  it("ignores unmatched post paths", () => {
    expect(resolveMorphingPostSlug(page("/posts/a/b"), list)).toBeNull();
  });

  it("shares nothing between two posts or two lists", () => {
    expect(resolveMorphingPostSlug(post("b"), post("a"))).toBeNull();
    expect(resolveMorphingPostSlug(list, list)).toBeNull();
  });
});
