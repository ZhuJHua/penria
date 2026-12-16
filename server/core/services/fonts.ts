/// <reference path="./cn-font-split.d.ts" />
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";
import { ulid } from "ulid";
import {
  type CustomFontSlotConfig,
  type CustomFontsSettings,
  type FontSlot,
  fontSlotSchema,
  type UpdateFontWeightsInput,
  updateFontWeightsSchema,
} from "../../../shared/schema";
import { FontError } from "../errors";
import { parseSchemaOnce } from "../validation";
import { inspectFontBuffer } from "./font-inspect";
import type { SettingsService } from "./settings";

export const MAX_FONT_UPLOAD_BYTES = 32 * 1024 * 1024;
export const FONT_CHUNK_SIZE_BYTES = 70 * 1024;

export const FONT_FAMILY_BY_SLOT: Record<FontSlot, string> = {
  reading: "Penria Custom Reading",
  ui: "Penria Custom UI",
};

const BUNDLE_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const BUNDLE_FILE_RE = /^(?:result\.css|[A-Za-z0-9._-]{1,120}\.woff2)$/;

export interface SplitFontShard {
  fileName: string;
  unicodeRange: string;
  data: Uint8Array;
}

export type FontSplitterFn = (params: {
  input: Uint8Array;
  fontFamily: string;
  chunkSize: number;
}) => Promise<SplitFontShard[]>;

function parseFontFaceShards(
  cssText: string,
  filesByName: ReadonlyMap<string, Uint8Array>,
): SplitFontShard[] {
  const shards: SplitFontShard[] = [];
  const seen = new Set<string>();
  for (const [, block] of cssText.matchAll(/@font-face\s*\{([^}]+)\}/g)) {
    const urlMatch = /url\(\s*['"]?([^'"\s)]+\.woff2)['"]?\s*\)/i.exec(block ?? "");
    const rangeMatch = /unicode-range:\s*([^;\r\n}]+)/i.exec(block ?? "");
    if (!urlMatch?.[1] || !rangeMatch?.[1]) continue;
    const fileName = basename(urlMatch[1]);
    if (!BUNDLE_FILE_RE.test(fileName) || fileName === "result.css") continue;
    const data = filesByName.get(fileName);
    if (!data || data.byteLength === 0) continue;
    const unicodeRange = rangeMatch[1].trim();
    if (
      !/^U\+[0-9A-Fa-f?-]+(?:\s*,\s*U\+[0-9A-Fa-f?-]+)*$/i.test(unicodeRange) ||
      seen.has(`${fileName}|${unicodeRange}`)
    )
      continue;
    seen.add(`${fileName}|${unicodeRange}`);
    shards.push({ fileName, unicodeRange, data });
  }
  return shards;
}

async function defaultCnFontSplit({
  input,
  fontFamily,
  chunkSize,
}: {
  input: Uint8Array;
  fontFamily: string;
  chunkSize: number;
}): Promise<SplitFontShard[]> {
  // Import the Node ESM entry directly to bypass cn-font-split's CJS auto-loader.
  const { fontSplit } = await import("cn-font-split/dist/node/index.mjs");
  const emitted = new Map<string, Uint8Array>();

  try {
    await fontSplit({
      input,
      outDir: "virtual",
      targetType: "woff2",
      chunkSize,
      testHtml: false,
      reporter: false,
      silent: true,
      css: { fontFamily, fontDisplay: "swap" },
      outputFile: async (filePath, data) => {
        const name = basename(filePath);
        const bytes = typeof data === "string" ? Buffer.from(data, "utf8") : new Uint8Array(data);
        emitted.set(name, bytes);
      },
    });
  } catch (error) {
    throw new FontError(
      "split_failed",
      422,
      error instanceof Error ? `Font sharding failed: ${error.message}` : "Font sharding failed",
    );
  }

  const cssBytes =
    emitted.get("result.css") ?? [...emitted.entries()].find(([k]) => k.endsWith(".css"))?.[1];
  if (!cssBytes) {
    throw new FontError("split_failed", 422, "Font splitter did not produce CSS output");
  }
  const shards = parseFontFaceShards(Buffer.from(cssBytes).toString("utf8"), emitted);
  if (shards.length === 0) {
    throw new FontError("split_failed", 422, "Font splitter produced no WOFF2 subsets");
  }
  return shards;
}

// Generates deterministic @font-face CSS:
// - Static fonts OMIT font-weight so body stays regular and headings/strong use standard bold.
// - Variable fonts declare font-weight: <min> <max> from the fvar wght axis.
export function buildFontBundleCss({
  fontFamily,
  shards,
  weightRange,
}: {
  fontFamily: string;
  shards: readonly Pick<SplitFontShard, "fileName" | "unicodeRange">[];
  weightRange: [number, number] | null;
}): string {
  const safeFamily = fontFamily.replace(/["\\\r\n]/g, "");
  const weightLine = weightRange ? `  font-weight: ${weightRange[0]} ${weightRange[1]};\n` : "";
  return shards
    .map(
      (shard) =>
        `@font-face {\n  font-family: "${safeFamily}";\n  src: url("./${shard.fileName}") format("woff2");\n  font-style: normal;\n  font-display: swap;\n${weightLine}  unicode-range: ${shard.unicodeRange};\n}`,
    )
    .join("\n\n");
}

function sanitizeOriginalName(raw: string | undefined, format: "ttf" | "otf" | "woff2"): string {
  const cleaned = basename(raw ?? "")
    .replace(/[\r\n\0/\\]+/g, "")
    .trim();
  if (cleaned) return cleaned.slice(0, 200);
  return `custom-font.${format}`;
}

function parseFontSlot(rawSlot: string): FontSlot {
  const parsed = fontSlotSchema.safeParse(rawSlot);
  if (!parsed.success) {
    throw new FontError("invalid_slot", 400, "Font slot must be 'reading' or 'ui'");
  }
  return parsed.data;
}

function checkBundle(current: CustomFontSlotConfig | null, expectedBundleId?: string) {
  if (expectedBundleId !== undefined && current?.bundleId !== expectedBundleId) {
    throw new FontError("font_bundle_conflict", 409, "The font in this slot has changed", current);
  }
}

export class FontService {
  private readonly resolvedRoot: string;
  private settingsQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly fontsDir: string,
    private readonly settings: SettingsService,
    private readonly splitter: FontSplitterFn = defaultCnFontSplit,
  ) {
    this.resolvedRoot = resolve(fontsDir);
  }

  private runSettingsMutation<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.settingsQueue.then(fn, fn);
    this.settingsQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async upload(
    rawSlot: string,
    buffer: Uint8Array,
    originalName?: string,
  ): Promise<{ font: CustomFontSlotConfig; fonts: CustomFontsSettings }> {
    const slot = parseFontSlot(rawSlot);

    if (buffer.byteLength === 0) {
      throw new FontError("invalid_font", 400, "Font file is empty");
    }
    if (buffer.byteLength > MAX_FONT_UPLOAD_BYTES) {
      throw new FontError("file_too_large", 413, "Font file exceeds 32 MB limit");
    }

    const inspected = inspectFontBuffer(buffer);
    const fontFamily = FONT_FAMILY_BY_SLOT[slot];
    const shards = await this.splitter({
      input: buffer,
      fontFamily,
      chunkSize: FONT_CHUNK_SIZE_BYTES,
    });
    if (shards.length === 0) {
      throw new FontError("split_failed", 422, "Font splitter produced no WOFF2 subsets");
    }

    const css = buildFontBundleCss({
      fontFamily,
      shards,
      weightRange: inspected.isVariable ? inspected.weightRange : null,
    });

    const bundleId = ulid().toLowerCase();
    const tmpDir = join(this.fontsDir, `.tmp-${bundleId}`);
    const finalDir = join(this.fontsDir, bundleId);
    mkdirSync(tmpDir, { recursive: true });

    let totalBytes = 0;
    const writtenFiles = new Set<string>();
    try {
      for (const shard of shards) {
        if (!writtenFiles.has(shard.fileName)) {
          writeFileSync(join(tmpDir, shard.fileName), shard.data);
          writtenFiles.add(shard.fileName);
          totalBytes += shard.data.byteLength;
        }
      }
      writeFileSync(join(tmpDir, "result.css"), css, "utf8");
      renameSync(tmpDir, finalDir);
    } catch (error) {
      rmSync(tmpDir, { recursive: true, force: true });
      throw error;
    }

    const chunkCount = writtenFiles.size;
    const config: CustomFontSlotConfig = {
      bundleId,
      cssUrl: `/api/fonts/${bundleId}/result.css`,
      fontFamily,
      originalName: sanitizeOriginalName(originalName, inspected.format),
      familyName: inspected.familyName,
      format: inspected.format,
      isVariable: inspected.isVariable,
      weightRange: inspected.weightRange,
      defaultWeight: inspected.defaultWeight,
      defaultWeights: inspected.defaultWeights,
      weights: inspected.defaultWeights ? { ...inspected.defaultWeights } : null,
      instances: inspected.instances.slice(0, 64),
      chunkCount,
      totalBytes,
      avgChunkBytes: Math.max(1, Math.round(totalBytes / chunkCount)),
      uploadedAt: new Date().toISOString(),
    };

    let previousBundleId: string | undefined;
    let fonts: CustomFontsSettings;
    try {
      const committed = await this.runSettingsMutation(async () => {
        const current = await this.settings.getFresh();
        const prevId = current.fonts[slot]?.bundleId;
        const nextFonts = await this.settings.updateFonts({
          ...current.fonts,
          [slot]: config,
        });
        return { prevId, nextFonts };
      });
      previousBundleId = committed.prevId;
      fonts = committed.nextFonts;
    } catch (error) {
      rmSync(finalDir, { recursive: true, force: true });
      throw error;
    }

    if (previousBundleId && previousBundleId !== bundleId && BUNDLE_ID_RE.test(previousBundleId)) {
      rmSync(join(this.fontsDir, previousBundleId), { recursive: true, force: true });
    }

    return { font: config, fonts };
  }

  async updateWeights(
    rawSlot: string,
    rawInput: UpdateFontWeightsInput,
  ): Promise<{ font: CustomFontSlotConfig; fonts: CustomFontsSettings }> {
    const slot = parseFontSlot(rawSlot);
    const input = parseSchemaOnce(updateFontWeightsSchema, rawInput);

    return this.runSettingsMutation(async () => {
      const currentSettings = await this.settings.getFresh();
      const current = currentSettings.fonts[slot];
      checkBundle(current, input.expectedBundleId);
      if (!current) {
        throw new FontError("font_not_configured", 404, "No custom font is uploaded for this slot");
      }
      if (!current.isVariable || !current.weightRange || !current.defaultWeights) {
        throw new FontError(
          "static_font_weights",
          400,
          "Static fonts do not support custom weight mapping",
        );
      }

      let nextWeights = current.defaultWeights;
      if ("weights" in input) {
        const [minW, maxW] = current.weightRange;
        for (const value of Object.values(input.weights)) {
          if (value < minW || value > maxW) {
            throw new FontError(
              "invalid_weight_range",
              422,
              `Weights must be within the font's fvar wght range (${minW}–${maxW})`,
            );
          }
        }
        nextWeights = input.weights;
      }

      const updatedSlot: CustomFontSlotConfig = {
        ...current,
        weights: { ...nextWeights },
      };
      const fonts = await this.settings.updateFonts({
        ...currentSettings.fonts,
        [slot]: updatedSlot,
      });
      return { font: updatedSlot, fonts };
    });
  }

  async remove(
    rawSlot: string,
    expectedBundleId?: string,
  ): Promise<{ deleted: true; fonts: CustomFontsSettings }> {
    const slot = parseFontSlot(rawSlot);

    const { previousBundleId, fonts } = await this.runSettingsMutation(async () => {
      const currentSettings = await this.settings.getFresh();
      checkBundle(currentSettings.fonts[slot], expectedBundleId);
      const prevId = currentSettings.fonts[slot]?.bundleId;
      const nextFonts = await this.settings.updateFonts({
        ...currentSettings.fonts,
        [slot]: null,
      });
      return { previousBundleId: prevId, fonts: nextFonts };
    });

    if (previousBundleId && BUNDLE_ID_RE.test(previousBundleId)) {
      rmSync(join(this.fontsDir, previousBundleId), { recursive: true, force: true });
    }
    return { deleted: true, fonts };
  }

  async readAsset(
    bundleId: string,
    fileName: string,
  ): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    if (!BUNDLE_ID_RE.test(bundleId) || !BUNDLE_FILE_RE.test(fileName)) {
      return null;
    }
    const targetPath = resolve(this.resolvedRoot, bundleId, fileName);
    if (!targetPath.startsWith(`${this.resolvedRoot}${sep}`)) {
      return null;
    }
    try {
      const bytes = await readFile(targetPath);
      return {
        bytes,
        contentType: fileName === "result.css" ? "text/css; charset=utf-8" : "font/woff2",
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
}
