import { describe, expect, it } from "vitest";
import { boxTransform, getMotionPreset, INK_EASE, supportsWaapi } from "./motion";

describe("unified Anime.js motion presets", () => {
  it("returns valid cached timings for page and snappy presets", () => {
    for (const name of ["page", "snappy"] as const) {
      const first = getMotionPreset(name);
      const second = getMotionPreset(name);
      expect(second).toBe(first);
      expect(first.duration).toBeGreaterThan(0);
      expect(typeof first.ease).toBe("string");
      expect(first.ease.length).toBeGreaterThan(0);
    }
  });

  it("falls back to INK_EASE when WAAPI is unavailable (Node/SSR)", () => {
    expect(supportsWaapi()).toBe(false);
    expect(getMotionPreset("page").ease).toBe(INK_EASE);
  });
});

describe("boxTransform", () => {
  const rest = { left: 20, top: 200, width: 350, height: 250 };

  it("is the identity for an element already at rest", () => {
    expect(boxTransform(rest, rest)).toBe("translate3d(0px, 0px, 0) scale(1)");
  });

  it("moves centers and scales by width", () => {
    const thumb = { left: 20, top: 500, width: 175, height: 125 };
    expect(boxTransform(rest, thumb)).toBe("translate3d(-87.5px, 237.5px, 0) scale(0.5)");
  });
});
