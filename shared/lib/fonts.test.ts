import { describe, expect, it } from "vitest";
import { customFontsSettingsSchema, setManualFontSchema } from "../schema";
import {
  buildFontCssVars,
  formatFontFamilyStack,
  getSlotPreviewFontFamily,
  isSameSlotFont,
  normalizeManualFontFamily,
  parseCustomFontFamilyList,
} from "./fonts";

describe("two-slot manual font CSS variable mapping", () => {
  it("validates, normalizes, and formats manual CSS font stacks", () => {
    expect(parseCustomFontFamilyList(' "Songti SC" ， Noto Serif SC , serif ')).toEqual([
      "Songti SC",
      "Noto Serif SC",
      "serif",
    ]);
    expect(normalizeManualFontFamily('"Songti SC", Georgia, serif')).toBe(
      "Songti SC, Georgia, serif",
    );
    expect(formatFontFamilyStack("Songti SC, Georgia, serif", "var(--default-serif)")).toBe(
      '"Songti SC", "Georgia", serif, var(--default-serif)',
    );
    expect(parseCustomFontFamilyList("Inter; color: red")).toBeNull();
    expect(parseCustomFontFamilyList("inherit")).toBeNull();
    expect(parseCustomFontFamilyList('url("x")')).toBeNull();

    expect(
      setManualFontSchema.parse({
        fontFamily: '"Songti SC", "Noto Serif SC", serif',
        applyToBoth: true,
      }),
    ).toEqual({
      fontFamily: "Songti SC, Noto Serif SC, serif",
      applyToBoth: true,
    });
  });

  it("maps reading and ui manual font slots independently without overriding weights", () => {
    const vars = buildFontCssVars({
      reading: {
        source: "manual",
        fontFamily: "Songti SC, Noto Serif SC, serif",
        updatedAt: "2026-04-02T00:00:00.000Z",
      },
      ui: {
        source: "manual",
        fontFamily: "Inter, PingFang SC, sans-serif",
        updatedAt: "2026-04-02T00:00:00.000Z",
      },
    });
    expect(vars).toEqual({
      "--custom-reading": '"Songti SC", "Noto Serif SC", serif, var(--default-serif)',
      "--custom-interface": '"Inter", "PingFang SC", sans-serif, var(--default-sans)',
    });
  });

  it("compares slots and resolves live preview font stacks", () => {
    const reading = {
      source: "manual" as const,
      fontFamily: "Georgia, serif",
      updatedAt: "2026-04-02T00:00:00.000Z",
    };
    const sameUi = {
      source: "manual" as const,
      fontFamily: "Georgia, serif",
      updatedAt: "2026-04-03T00:00:00.000Z",
    };
    const otherUi = {
      source: "manual" as const,
      fontFamily: "Inter, sans-serif",
      updatedAt: "2026-04-03T00:00:00.000Z",
    };

    expect(isSameSlotFont(reading, sameUi)).toBe(true);
    expect(isSameSlotFont(reading, otherUi)).toBe(false);
    expect(isSameSlotFont(reading, null)).toBe(false);

    expect(getSlotPreviewFontFamily("reading", null)).toBe("var(--default-serif)");
    expect(getSlotPreviewFontFamily("reading", reading)).toBe(
      '"Georgia", serif, var(--default-serif)',
    );
    expect(getSlotPreviewFontFamily("ui", otherUi, "PingFang SC, sans-serif")).toBe(
      '"PingFang SC", sans-serif, var(--default-sans)',
    );
  });

  it("drops retired uploaded-font DB slots on read while preserving manual slots", () => {
    const hydrated = customFontsSettingsSchema.parse({
      reading: {
        source: "upload",
        bundleId: "abc1234567",
        cssUrl: "/api/fonts/abc1234567/result.css",
        fontFamily: "Penria Custom Reading",
        originalName: "HanaMinA.ttf",
        format: "ttf",
        isVariable: false,
        weightRange: null,
        defaultWeight: null,
        defaultWeights: null,
        weights: null,
        instances: [],
        chunkCount: 2,
        totalBytes: 1024,
        avgChunkBytes: 512,
        uploadedAt: "2026-04-01T00:00:00.000Z",
      },
      ui: {
        source: "manual",
        fontFamily: "PingFang SC, sans-serif",
        updatedAt: "2026-04-02T00:00:00.000Z",
      },
    });
    expect(hydrated).toEqual({
      reading: null,
      ui: {
        source: "manual",
        fontFamily: "PingFang SC, sans-serif",
        updatedAt: "2026-04-02T00:00:00.000Z",
      },
    });
  });
});
