import type { CustomFontsSettings, FontSlot, ManualFontSlotConfig } from "../schema";

const CSS_FORBIDDEN_FONT_FAMILY_CHARS = /[{};:()<>@\\\r\n\f\0]|\/\*|\*\//;
const CSS_FORBIDDEN_FONT_KEYWORDS = new Set([
  "inherit",
  "initial",
  "unset",
  "revert",
  "revert-layer",
  "default",
  "none",
  "normal",
]);

export function parseCustomFontFamilyList(raw: string): string[] | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 200 || CSS_FORBIDDEN_FONT_FAMILY_CHARS.test(trimmed)) {
    return null;
  }
  const families: string[] = [];
  for (const part of trimmed.split(/[,，]/)) {
    let token = part.trim();
    if (!token) continue;
    if (
      (token.startsWith('"') && token.endsWith('"') && token.length >= 2) ||
      (token.startsWith("'") && token.endsWith("'") && token.length >= 2)
    ) {
      token = token.slice(1, -1).trim();
    }
    if (
      !token ||
      token.length > 100 ||
      /["']/.test(token) ||
      CSS_FORBIDDEN_FONT_KEYWORDS.has(token.toLowerCase())
    ) {
      return null;
    }
    families.push(token);
  }
  if (families.length === 0 || families.length > 12) return null;
  return families;
}

export function normalizeManualFontFamily(raw: string): string | null {
  const list = parseCustomFontFamilyList(raw);
  return list ? list.join(", ") : null;
}

export const FONT_WEIGHT_KEYS = ["light", "regular", "medium", "semibold", "bold"] as const;
export type FontWeightKey = (typeof FONT_WEIGHT_KEYS)[number];

export const DEFAULT_FONT_WEIGHTS: Readonly<Record<FontWeightKey, number>> = {
  light: 300,
  regular: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
};

export const EMPTY_CUSTOM_FONTS: CustomFontsSettings = {
  reading: null,
  ui: null,
};

export const FONT_SLOT_META: Readonly<
  Record<FontSlot, { cssSlot: "reading" | "interface"; fallback: string }>
> = {
  reading: { cssSlot: "reading", fallback: "var(--default-serif)" },
  ui: { cssSlot: "interface", fallback: "var(--default-sans)" },
};

const CSS_GENERIC_FAMILIES = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
  "ui-rounded",
  "emoji",
  "math",
  "fangsong",
]);

function escapeCssFamily(family: string): string {
  return family
    .replace(/[\r\n\f\0]/g, "")
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"');
}

export function isSameSlotFont(
  a: ManualFontSlotConfig | null | undefined,
  b: ManualFontSlotConfig | null | undefined,
): boolean {
  if (!a || !b) return false;
  return a.fontFamily === b.fontFamily;
}

export function formatFontFamilyStack(raw: string, fallback: string): string {
  const list = parseCustomFontFamilyList(raw);
  if (!list) return `"${escapeCssFamily(raw)}", ${fallback}`;
  const formatted = list.map((name) => {
    const lower = name.toLowerCase();
    return CSS_GENERIC_FAMILIES.has(lower) ? lower : `"${escapeCssFamily(name)}"`;
  });
  return `${formatted.join(", ")}, ${fallback}`;
}

export function buildFontCssVars(
  fonts: CustomFontsSettings | null | undefined,
): Record<string, string> {
  if (!fonts) return {};
  const vars: Record<string, string> = {};

  for (const slot of ["reading", "ui"] as const) {
    const config = fonts[slot];
    if (!config) continue;
    const { cssSlot, fallback } = FONT_SLOT_META[slot];
    vars[`--custom-${cssSlot}`] = formatFontFamilyStack(config.fontFamily, fallback);
  }

  return vars;
}

export function getSlotPreviewFontFamily(
  slot: FontSlot,
  config: ManualFontSlotConfig | null | undefined,
  manualDraft?: string,
): string {
  const { fallback } = FONT_SLOT_META[slot];
  if (manualDraft && parseCustomFontFamilyList(manualDraft)) {
    return formatFontFamilyStack(manualDraft, fallback);
  }
  if (!config) return fallback;
  return formatFontFamilyStack(config.fontFamily, fallback);
}
