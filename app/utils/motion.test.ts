import { describe, expect, it } from "vitest";
import { boxTransform } from "./motion";

describe("boxTransform", () => {
  const rest = { left: 20, top: 200, width: 350, height: 250 };

  it("moves centers and scales by width", () => {
    const thumb = { left: 20, top: 500, width: 175, height: 125 };
    expect(boxTransform(rest, thumb)).toBe("translate3d(-87.5px, 237.5px, 0) scale(0.5)");
  });
});
