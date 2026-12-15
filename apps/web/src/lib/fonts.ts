import type {
  CustomFontSlotConfig,
  CustomFontsSettings,
  FontSlot,
  FontWeightMap,
} from "@penria/schema";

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

const SLOT_META: Readonly<
  Record<FontSlot, { cssSlot: "reading" | "interface"; fallback: string }>
> = {
  reading: { cssSlot: "reading", fallback: "var(--default-serif)" },
  ui: { cssSlot: "interface", fallback: "var(--default-sans)" },
};

function escapeCssFamily(family: string): string {
  return family
    .replace(/[\r\n\f\0]/g, "")
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"');
}

export function getActiveFontWeights(
  config: CustomFontSlotConfig | null | undefined,
): FontWeightMap | null {
  if (!config?.isVariable) return null;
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
    const { cssSlot, fallback } = SLOT_META[slot];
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
  if (fonts.reading?.cssUrl) {
    links.push({
      rel: "stylesheet",
      href: fonts.reading.cssUrl,
      "data-penria-font-slot": "reading",
    });
  }
  if (fonts.ui?.cssUrl) {
    links.push({
      rel: "stylesheet",
      href: fonts.ui.cssUrl,
      "data-penria-font-slot": "ui",
    });
  }
  return links;
}

export function getSlotPreviewFontFamily(
  slot: FontSlot,
  config: CustomFontSlotConfig | null | undefined,
): string {
  const { fallback } = SLOT_META[slot];
  if (!config) return fallback;
  return `"${escapeCssFamily(config.fontFamily)}", ${fallback}`;
}

export function applyFontsToDocument(fonts: CustomFontsSettings | null | undefined): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;

  for (const slot of ["reading", "ui"] as const) {
    const { cssSlot } = SLOT_META[slot];
    root.style.removeProperty(`--custom-${cssSlot}`);
    for (const key of FONT_WEIGHT_KEYS) {
      root.style.removeProperty(`--${cssSlot}-weight-${key}`);
    }

    const config = fonts?.[slot] ?? null;
    const selector = `link[data-penria-font-slot="${slot}"]`;
    const existingLinks = [...document.head.querySelectorAll<HTMLLinkElement>(selector)];
    if (!config) {
      for (const link of existingLinks) link.remove();
    } else if (existingLinks.length > 0) {
      const [primary, ...duplicates] = existingLinks;
      for (const dup of duplicates) dup.remove();
      if (primary!.getAttribute("href") !== config.cssUrl) {
        primary!.setAttribute("href", config.cssUrl);
      }
    } else {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = config.cssUrl;
      link.dataset.penriaFontSlot = slot;
      document.head.append(link);
    }
  }

  for (const [prop, value] of Object.entries(buildFontCssVars(fonts))) {
    root.style.setProperty(prop, value);
  }
}
