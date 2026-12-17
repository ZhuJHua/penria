import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { customFontSlotConfigSchema, type UploadedFontSlotConfig } from "../schema";
import {
  buildFontCssVars,
  getFontStylesheetLinks,
  getSlotPreviewFontFamily,
  normalizeManualFontFamily,
} from "./fonts";
import { nextTheme, parseThemePreference, resolveTheme, THEME_BOOT_SCRIPT } from "./theme";

const baseSlot: Omit<
  UploadedFontSlotConfig,
  "isVariable" | "weightRange" | "defaultWeight" | "defaultWeights" | "weights"
> = {
  source: "upload",
  bundleId: "abc1234567",
  cssUrl: "/api/fonts/abc1234567/result.css",
  fontFamily: "Penria Custom Reading",
  originalName: "TestFont.ttf",
  familyName: "TestFont",
  format: "ttf",
  instances: [],
  chunkCount: 12,
  totalBytes: 840_000,
  avgChunkBytes: 70_000,
  uploadedAt: "2026-12-07T00:00:00.000Z",
};

describe("two-slot font CSS variable mapping", () => {
  it("maps static fonts to normal body and standard bold headings without weight numbers", () => {
    const vars = buildFontCssVars({
      reading: {
        ...baseSlot,
        isVariable: false,
        weightRange: null,
        defaultWeight: null,
        defaultWeights: null,
        weights: null,
      },
      ui: null,
    });

    expect(vars["--custom-reading"]).toBe('"Penria Custom Reading", var(--default-serif)');
    expect(vars["--reading-weight-light"]).toBe("normal");
    expect(vars["--reading-weight-regular"]).toBe("normal");
    expect(vars["--reading-weight-medium"]).toBe("normal");
    expect(vars["--reading-weight-semibold"]).toBe("bold");
    expect(vars["--reading-weight-bold"]).toBe("bold");
    expect(vars["--custom-interface"]).toBeUndefined();
  });

  it("maps variable fonts independently across reading and ui slots", () => {
    const vars = buildFontCssVars({
      reading: {
        ...baseSlot,
        isVariable: true,
        weightRange: [150, 700],
        defaultWeight: 330,
        defaultWeights: { light: 250, regular: 330, medium: 380, semibold: 520, bold: 630 },
        weights: { light: 250, regular: 330, medium: 400, semibold: 520, bold: 650 },
      },
      ui: {
        ...baseSlot,
        bundleId: "ui98765432",
        cssUrl: "/api/fonts/ui98765432/result.css",
        fontFamily: "Penria Custom UI",
        isVariable: true,
        weightRange: [300, 700],
        defaultWeight: 400,
        defaultWeights: { light: 300, regular: 400, medium: 500, semibold: 600, bold: 700 },
        weights: null,
      },
    });

    expect(vars["--reading-weight-regular"]).toBe("330");
    expect(vars["--reading-weight-medium"]).toBe("400");
    expect(vars["--reading-weight-bold"]).toBe("650");
    expect(vars["--custom-interface"]).toBe('"Penria Custom UI", var(--default-sans)');
    expect(vars["--interface-weight-regular"]).toBe("400");
    expect(vars["--interface-weight-bold"]).toBe("700");

    const sharedSlot = {
      ...baseSlot,
      isVariable: false,
      weightRange: null,
      defaultWeight: null,
      defaultWeights: null,
      weights: null,
    };
    expect(getFontStylesheetLinks({ reading: sharedSlot, ui: null })).toEqual([
      {
        rel: "stylesheet",
        href: "/api/fonts/abc1234567/result.css",
        "data-penria-font-slot": "reading",
      },
    ]);
    // Deduplicates stylesheet links when reading and UI share one bundle.
    expect(getFontStylesheetLinks({ reading: sharedSlot, ui: { ...sharedSlot } })).toEqual([
      {
        rel: "stylesheet",
        href: "/api/fonts/abc1234567/result.css",
        "data-penria-font-slot": "reading",
      },
    ]);
  });

  it("supports manual font stacks, unquoted generic keywords, validation, and legacy upload rows", () => {
    // Legacy uploaded JSON rows without `source` still hydrate as uploaded fonts.
    const { source: _omitted, ...legacyUpload } = {
      ...baseSlot,
      isVariable: false,
      weightRange: null,
      defaultWeight: null,
      defaultWeights: null,
      weights: null,
    };
    const parsedLegacy = customFontSlotConfigSchema.parse(legacyUpload);
    expect(parsedLegacy.source).toBe("upload");

    expect(normalizeManualFontFamily('  "Songti SC"， Noto Serif SC, serif ')).toBe(
      "Songti SC, Noto Serif SC, serif",
    );
    expect(normalizeManualFontFamily("PingFang SC; color: red")).toBeNull();
    expect(normalizeManualFontFamily("url(https://evil.example/a.woff2)")).toBeNull();
    expect(normalizeManualFontFamily("inherit")).toBeNull();
    expect(normalizeManualFontFamily('  "unclosed  ')).toBeNull();

    const manualReading = customFontSlotConfigSchema.parse({
      source: "manual",
      fontFamily: '"Songti SC", "Noto Serif SC", serif',
      updatedAt: "2026-12-17T00:00:00.000Z",
    });
    const vars = buildFontCssVars({
      reading: manualReading,
      ui: {
        source: "manual",
        fontFamily: "Inter, PingFang SC, sans-serif",
        updatedAt: "2026-12-17T00:00:00.000Z",
      },
    });
    expect(vars["--custom-reading"]).toBe(
      '"Songti SC", "Noto Serif SC", serif, var(--default-serif)',
    );
    expect(vars["--custom-interface"]).toBe(
      '"Inter", "PingFang SC", sans-serif, var(--default-sans)',
    );
    // Manual fonts keep standard 300-700 weights rather than overriding with static normal/bold.
    expect(vars["--reading-weight-regular"]).toBeUndefined();
    expect(vars["--interface-weight-bold"]).toBeUndefined();
    expect(getFontStylesheetLinks({ reading: manualReading, ui: null })).toEqual([]);
    expect(getSlotPreviewFontFamily("reading", null, "LXGW WenKai, serif")).toBe(
      '"LXGW WenKai", serif, var(--default-serif)',
    );
  });
});

describe("theme helpers", () => {
  it("cycles system -> light -> dark -> system and builds safe init script", () => {
    expect(nextTheme("system")).toBe("light");
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("system");
    expect(parseThemePreference("invalid", "dark")).toBe("dark");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("resolves system before paint and clears pointer focus on non-modifier keys", () => {
    const dataset: Record<string, string> = { themePref: "system" };
    const events: Record<string, (e: { key?: string }) => void> = {};
    let dark = false;
    runInNewContext(THEME_BOOT_SCRIPT, {
      document: {
        documentElement: {
          dataset,
          classList: {
            toggle: (_: string, on: boolean) => {
              dark = on;
            },
          },
        },
        addEventListener: (name: string, handler: (typeof events)[string]) => {
          events[name] = handler;
        },
      },
      matchMedia: () => ({ matches: true }),
    });
    expect(dark).toBe(true);
    expect(dataset.theme).toBe("dark");
    events.pointerdown!({});
    for (const key of ["Control", "Meta", "Shift", "Alt"]) events.keydown!({ key });
    expect(dataset.pointerFocus).toBe("");
    events.keydown!({ key: "Escape" });
    expect(dataset.pointerFocus).toBeUndefined();
    events.pointerdown!({});
    events.keydown!({ key: "Tab" });
    expect(dataset.pointerFocus).toBeUndefined();
  });
});
