import { describe, expect, it } from "vitest";
import { getMotionPreset, INK_EASE, supportsWaapi } from "./motion";

describe("unified Anime.js motion presets", () => {
  it("returns valid cached timings for page, snappy, and pop presets", () => {
    for (const name of ["page", "snappy", "pop"] as const) {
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
