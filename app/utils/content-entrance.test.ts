import { describe, expect, it } from "vitest";
import { isRectVisible } from "./content-entrance";

describe("isRectVisible", () => {
  it("checks viewport intersection accurately", () => {
    expect(isRectVisible({ top: 100, height: 32 }, 844)).toBe(true);
    expect(isRectVisible({ top: -10, height: 32 }, 844)).toBe(true);
    expect(isRectVisible({ top: -40, height: 32 }, 844)).toBe(false);
    expect(isRectVisible({ top: 844, height: 32 }, 844)).toBe(false);
    expect(isRectVisible({ top: 100, height: 0 }, 844)).toBe(false);
  });
});
