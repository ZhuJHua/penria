import { describe, expect, it } from "vitest";
import {
  beginPageTransition,
  computeTitleFlip,
  endPageTransition,
  isPageTransitionActive,
  isRectVisible,
  isSingleLineBox,
  isSupersededNavigation,
  markSupersededNavigation,
  resolveMorphingPostSlug,
  type TitleMetrics,
  whenPageTransitionIdle,
} from "./post-morph";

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

describe("isSingleLineBox & isRectVisible", () => {
  it("distinguishes single-line headings from wrapped ones", () => {
    expect(isSingleLineBox(30.8, 30.8, 22)).toBe(true);
    expect(isSingleLineBox(61.6, 30.8, 22)).toBe(false);
    expect(isSingleLineBox(34.5, Number.NaN, 26.5)).toBe(true);
    expect(isSingleLineBox(103.3, Number.NaN, 26.5)).toBe(false);
  });

  it("checks viewport intersection accurately", () => {
    expect(isRectVisible({ top: 100, height: 32 }, 844)).toBe(true);
    expect(isRectVisible({ top: -10, height: 32 }, 844)).toBe(true);
    expect(isRectVisible({ top: -40, height: 32 }, 844)).toBe(false);
    expect(isRectVisible({ top: 844, height: 32 }, 844)).toBe(false);
    expect(isRectVisible({ top: 100, height: 0 }, 844)).toBe(false);
  });
});

describe("computeTitleFlip", () => {
  const singleFrom: TitleMetrics = {
    left: 18.7,
    top: 454.7,
    width: 77.6,
    height: 30.8,
    fontSize: 22,
    singleLine: true,
  };
  const singleTo: TitleMetrics = {
    left: 18.7,
    top: 109.5,
    width: 94.4,
    height: 35.8,
    fontSize: 27.5,
    singleLine: true,
  };

  it("uses uniform font-size scale when both titles are single-line", () => {
    const flip = computeTitleFlip(singleFrom, singleTo, 844);
    expect(flip).not.toBeNull();
    expect(flip?.dx).toBeCloseTo(0, 5);
    expect(flip?.dy).toBeCloseTo(345.2, 1);
    expect(flip?.scale).toBeCloseTo(0.8, 5);
    expect(flip?.fadeIn).toBe(false);
  });

  it("translates without scaling when either title wraps across lines", () => {
    const wrappedFrom: TitleMetrics = {
      left: 18.7,
      top: 75,
      width: 346.6,
      height: 61.6,
      fontSize: 22,
      singleLine: false,
    };
    const wrappedTo: TitleMetrics = {
      left: 18.7,
      top: 109.5,
      width: 346.6,
      height: 103.3,
      fontSize: 26.5,
      singleLine: false,
    };

    const flip = computeTitleFlip(wrappedFrom, wrappedTo, 844);
    expect(flip).toEqual({
      dx: 0,
      dy: -34.5,
      scale: 1,
      fadeIn: true,
    });
  });

  it("returns null when either title is outside the viewport or unchanged", () => {
    expect(computeTitleFlip({ ...singleFrom, top: -80 }, singleTo, 844)).toBeNull();
    expect(computeTitleFlip(singleFrom, { ...singleTo, top: 900 }, 844)).toBeNull();
    expect(computeTitleFlip(singleTo, singleTo, 844)).toBeNull();
  });
});

describe("transition lifecycle helpers", () => {
  it("tracks superseded navigations without mutating route meta", () => {
    const route = { path: "/posts/a" };
    expect(isSupersededNavigation(route)).toBe(false);
    markSupersededNavigation(route);
    expect(isSupersededNavigation(route)).toBe(true);
  });

  it("ignores stale transition tokens and resolves when the latest transition ends", async () => {
    expect(isPageTransitionActive()).toBe(false);
    const first = beginPageTransition();
    const second = beginPageTransition();
    expect(isPageTransitionActive()).toBe(true);

    let resolved = false;
    const wait = whenPageTransitionIdle().then(() => {
      resolved = true;
    });

    endPageTransition(first);
    await Promise.resolve();
    expect(isPageTransitionActive()).toBe(true);
    expect(resolved).toBe(false);

    endPageTransition(second);
    await wait;
    expect(isPageTransitionActive()).toBe(false);
    expect(resolved).toBe(true);
  });
});
