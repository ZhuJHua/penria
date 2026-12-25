import type {
  CustomFontSlotConfig,
  CustomFontsSettings,
  FontSlot,
  FontWeightMap,
  ManualFontSlotConfig,
  UploadedFontSlotConfig,
} from "../schema";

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

export const DEFAULT_FONT_WEIGHTS: Readonly<FontWeightMap> = {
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

export function isUploadedFont(
  config: CustomFontSlotConfig | null | undefined,
): config is UploadedFontSlotConfig {
  return config?.source === "upload";
}

export function isManualFont(
  config: CustomFontSlotConfig | null | undefined,
): config is ManualFontSlotConfig {
  return config?.source === "manual";
}

export function isSameSlotFont(
  a: CustomFontSlotConfig | null | undefined,
  b: CustomFontSlotConfig | null | undefined,
): boolean {
  if (!a || !b || a.source !== b.source) return false;
  if (a.source === "upload" && b.source === "upload") return a.bundleId === b.bundleId;
  if (a.source === "manual" && b.source === "manual") return a.fontFamily === b.fontFamily;
  return false;
}

export function getFontDisplayName(config: CustomFontSlotConfig): string {
  if (config.source === "manual") return config.fontFamily;
  return config.familyName || config.originalName;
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

export function getActiveFontWeights(
  config: CustomFontSlotConfig | null | undefined,
): FontWeightMap | null {
  if (!isUploadedFont(config) || !config.isVariable) return null;
  return config.weights ?? config.defaultWeights ?? { ...DEFAULT_FONT_WEIGHTS };
}

export function isStandardFontWeightMap(weights: FontWeightMap | null | undefined): boolean {
  if (!weights) return true;
  return FONT_WEIGHT_KEYS.every((key) => weights[key] === DEFAULT_FONT_WEIGHTS[key]);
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

    if (config.source === "manual") {
      vars[`--custom-${cssSlot}`] = formatFontFamilyStack(config.fontFamily, fallback);
      continue;
    }

    vars[`--custom-${cssSlot}`] = `"${escapeCssFamily(config.fontFamily)}", ${fallback}`;

    if (config.isVariable) {
      const weights = getActiveFontWeights(config) ?? DEFAULT_FONT_WEIGHTS;
      for (const key of FONT_WEIGHT_KEYS) {
        vars[`--${cssSlot}-weight-${key}`] = String(weights[key]);
      }
    } else {
      vars[`--${cssSlot}-weight-light`] = "normal";
      vars[`--${cssSlot}-weight-regular`] = "normal";
      vars[`--${cssSlot}-weight-medium`] = "normal";
      vars[`--${cssSlot}-weight-semibold`] = "bold";
      vars[`--${cssSlot}-weight-bold`] = "bold";
    }
  }

  return vars;
}

interface FontStylesheetLink {
  rel: "stylesheet";
  href: string;
  "data-penria-font-slot": FontSlot;
}

export function getFontStylesheetLinks(
  fonts: CustomFontsSettings | null | undefined,
): FontStylesheetLink[] {
  if (!fonts) return [];
  const links: FontStylesheetLink[] = [];
  const seen = new Set<string>();
  for (const slot of ["reading", "ui"] as const) {
    const config = fonts[slot];
    if (!isUploadedFont(config) || seen.has(config.cssUrl)) continue;
    seen.add(config.cssUrl);
    links.push({
      rel: "stylesheet",
      href: config.cssUrl,
      "data-penria-font-slot": slot,
    });
  }
  return links;
}

export function getSlotPreviewFontFamily(
  slot: FontSlot,
  config: CustomFontSlotConfig | null | undefined,
  manualDraft?: string,
): string {
  const { fallback } = FONT_SLOT_META[slot];
  if (manualDraft && parseCustomFontFamilyList(manualDraft)) {
    return formatFontFamilyStack(manualDraft, fallback);
  }
  if (!config) return fallback;
  if (config.source === "manual") {
    return formatFontFamilyStack(config.fontFamily, fallback);
  }
  return `"${escapeCssFamily(config.fontFamily)}", ${fallback}`;
}
