import { describe, expect, it } from "vitest";
import { resolveMorphingPostSlug } from "./post-morph";

const list = { path: "/", params: {} };
const post = (slug: string) => ({ path: `/posts/${slug}`, params: { slug } });

describe("resolveMorphingPostSlug", () => {
  it("shares the title when entering or leaving a post", () => {
    expect(resolveMorphingPostSlug(post("a"), list)).toBe("a");
    expect(resolveMorphingPostSlug(list, post("a"))).toBe("a");
  });

  it("shares nothing between two posts or two lists", () => {
    expect(resolveMorphingPostSlug(post("b"), post("a"))).toBeNull();
    expect(resolveMorphingPostSlug(list, list)).toBeNull();
  });
});
