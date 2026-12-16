import { expect, it } from "vitest";
import { computeFitScale } from "./media-lightbox";

it("fits large images and diagrams into stage bounds without upscaling small images", () => {
  // Small image stays at 1x instead of upscaling blurry
  expect(computeFitScale(1400, 820, 320, 240, "image")).toBe(1);

  // Tall portrait photo scales down proportionally to fit viewport height
  const portrait = computeFitScale(1400, 820, 1440, 2160, "image");
  expect(portrait).toBeCloseTo((820 - 48) / 2160, 5);
  expect(Math.round(2160 * portrait)).toBeLessThanOrEqual(820 - 48);

  // Wide sequence SVG fits both desktop and mobile stages cleanly
  const mobileSeq = computeFitScale(390, 780, 1220, 1230, "svg");
  expect(mobileSeq).toBeCloseTo((390 - 52) / 1220, 5);
  expect(Math.round(1220 * mobileSeq)).toBeLessThanOrEqual(390 - 52);

  // Compact SVG scales up cleanly up to 1.5x cap
  expect(computeFitScale(1400, 820, 260, 180, "svg")).toBe(1.5);
});
