import { brotliDecompressSync } from "node:zlib";
import type { FontNamedInstance, FontWeightMap } from "../../../shared/schema";
import { FontError } from "../errors";

export interface InspectedFont {
  format: "ttf" | "otf" | "woff2";
  familyName: string;
  isVariable: boolean;
  weightRange: [number, number] | null;
  defaultWeight: number | null;
  defaultWeights: FontWeightMap | null;
  instances: FontNamedInstance[];
}

// W3C WOFF2 Known Table Tags (Section 5.1, indices 0..62).
const WOFF2_KNOWN_TAGS = [
  "cmap",
  "head",
  "hhea",
  "hmtx",
  "maxp",
  "name",
  "OS/2",
  "post",
  "cvt ",
  "fpgm",
  "glyf",
  "loca",
  "prep",
  "CFF ",
  "VORG",
  "EBDT",
  "EBLC",
  "gasp",
  "hdmx",
  "kern",
  "LTSH",
  "PCLT",
  "VDMX",
  "vhea",
  "vmtx",
  "BASE",
  "GDEF",
  "GPOS",
  "GSUB",
  "EBSC",
  "JSTF",
  "MATH",
  "CBDT",
  "CBLC",
  "COLR",
  "CPAL",
  "SVG ",
  "sbix",
  "acnt",
  "avar",
  "bdat",
  "bloc",
  "bsln",
  "cvar",
  "fdsc",
  "feat",
  "fmtx",
  "fvar",
  "gvar",
  "hsty",
  "just",
  "lcar",
  "mort",
  "morx",
  "opbd",
  "prop",
  "trak",
  "Zapf",
  "Silf",
  "Glat",
  "Gloc",
  "Feat",
  "Sill",
] as const;

const MAX_WOFF2_DECOMPRESSED_BYTES = 128 * 1024 * 1024;

function readTag(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset]!,
    bytes[offset + 1]!,
    bytes[offset + 2]!,
    bytes[offset + 3]!,
  );
}

function readUIntBase128(bytes: Uint8Array, startOffset: number): { value: number; next: number } {
  let accum = 0;
  let offset = startOffset;
  for (let i = 0; i < 5; i++) {
    if (offset >= bytes.byteLength) {
      throw new FontError("invalid_font", 400, "Truncated WOFF2 table directory");
    }
    const byte = bytes[offset++]!;
    if (i === 0 && byte === 0x80) {
      throw new FontError("invalid_font", 400, "Invalid WOFF2 UIntBase128 encoding");
    }
    if ((accum & 0xfe000000) !== 0) {
      throw new FontError("invalid_font", 400, "Overflow in WOFF2 UIntBase128");
    }
    accum = (accum << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) {
      return { value: accum >>> 0, next: offset };
    }
  }
  throw new FontError("invalid_font", 400, "WOFF2 UIntBase128 exceeds 5 bytes");
}

function extractSfntTables(
  bytes: Uint8Array,
  wanted: ReadonlySet<string>,
): Map<string, Uint8Array> {
  if (bytes.byteLength < 12) {
    throw new FontError("invalid_font", 400, "Truncated font header");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numTables = view.getUint16(4, false);
  const dirEnd = 12 + numTables * 16;
  if (numTables === 0 || dirEnd > bytes.byteLength) {
    throw new FontError("invalid_font", 400, "Corrupted SFNT table directory");
  }
  const tables = new Map<string, Uint8Array>();
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    const tag = readTag(bytes, rec);
    if (!wanted.has(tag)) continue;
    const offset = view.getUint32(rec + 8, false);
    const length = view.getUint32(rec + 12, false);
    if (offset + length > bytes.byteLength) {
      throw new FontError("invalid_font", 400, `Corrupted ${tag} table bounds`);
    }
    tables.set(tag, bytes.subarray(offset, offset + length));
  }
  return tables;
}

function extractWoff2Tables(
  bytes: Uint8Array,
  wanted: ReadonlySet<string>,
): Map<string, Uint8Array> {
  if (bytes.byteLength < 48) {
    throw new FontError("invalid_font", 400, "Truncated WOFF2 header");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numTables = view.getUint16(12, false);
  const totalCompressedSize = view.getUint32(20, false);
  if (numTables === 0) {
    throw new FontError("invalid_font", 400, "Empty WOFF2 font");
  }

  let cursor = 48;
  const entries: { tag: string; streamLength: number; transformed: boolean }[] = [];
  for (let i = 0; i < numTables; i++) {
    if (cursor >= bytes.byteLength) {
      throw new FontError("invalid_font", 400, "Truncated WOFF2 directory");
    }
    const flags = bytes[cursor++]!;
    const tagIdx = flags & 0x3f;
    const transformVersion = (flags >>> 6) & 0x03;

    let tag: string;
    if (tagIdx === 63) {
      if (cursor + 4 > bytes.byteLength) {
        throw new FontError("invalid_font", 400, "Truncated WOFF2 custom tag");
      }
      tag = readTag(bytes, cursor);
      cursor += 4;
    } else {
      tag = WOFF2_KNOWN_TAGS[tagIdx]!;
    }

    const orig = readUIntBase128(bytes, cursor);
    cursor = orig.next;

    const isGlyfOrLoca = tag === "glyf" || tag === "loca";
    const hasTransformLength = isGlyfOrLoca ? transformVersion === 0 : transformVersion !== 0;
    let streamLength = orig.value;
    if (hasTransformLength) {
      const xform = readUIntBase128(bytes, cursor);
      cursor = xform.next;
      streamLength = xform.value;
    }
    entries.push({ tag, streamLength, transformed: hasTransformLength });
  }

  if (cursor + totalCompressedSize > bytes.byteLength) {
    throw new FontError("invalid_font", 400, "Truncated WOFF2 compressed stream");
  }

  let decompressed: Buffer;
  try {
    decompressed = brotliDecompressSync(bytes.subarray(cursor, cursor + totalCompressedSize), {
      maxOutputLength: MAX_WOFF2_DECOMPRESSED_BYTES,
    });
  } catch {
    throw new FontError("invalid_font", 400, "Failed to decompress WOFF2 stream");
  }

  const tables = new Map<string, Uint8Array>();
  let streamOffset = 0;
  for (const entry of entries) {
    if (streamOffset + entry.streamLength > decompressed.byteLength) {
      throw new FontError("invalid_font", 400, "Corrupted WOFF2 decompressed table bounds");
    }
    if (wanted.has(entry.tag) && !entry.transformed) {
      tables.set(
        entry.tag,
        new Uint8Array(
          decompressed.buffer,
          decompressed.byteOffset + streamOffset,
          entry.streamLength,
        ),
      );
    }
    streamOffset += entry.streamLength;
  }
  return tables;
}

function decodeUtf16Be(bytes: Uint8Array): string {
  const chars: string[] = [];
  for (let i = 0; i + 1 < bytes.byteLength; i += 2) {
    chars.push(String.fromCharCode((bytes[i]! << 8) | bytes[i + 1]!));
  }
  return chars.join("");
}

function decodeLatin1(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += String.fromCharCode(byte);
  return out;
}

function parseNameTable(table: Uint8Array | undefined): Map<number, string> {
  const names = new Map<number, string>();
  if (!table || table.byteLength < 6) return names;

  const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
  const count = view.getUint16(2, false);
  const stringOffset = view.getUint16(4, false);
  if (6 + count * 12 > table.byteLength || stringOffset > table.byteLength) return names;

  // Score records so Windows Unicode en-US > Windows Unicode > Unicode > Mac Roman.
  const bestScore = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const rec = 6 + i * 12;
    const platformID = view.getUint16(rec, false);
    const encodingID = view.getUint16(rec + 2, false);
    const languageID = view.getUint16(rec + 4, false);
    const nameID = view.getUint16(rec + 6, false);
    const length = view.getUint16(rec + 8, false);
    const offset = view.getUint16(rec + 10, false);

    const start = stringOffset + offset;
    if (start + length > table.byteLength || length === 0) continue;

    let score = 0;
    let decoded = "";
    if (platformID === 3 && (encodingID === 1 || encodingID === 10)) {
      score = languageID === 0x0409 ? 40 : 30;
      decoded = decodeUtf16Be(table.subarray(start, start + length));
    } else if (platformID === 0) {
      score = 25;
      decoded = decodeUtf16Be(table.subarray(start, start + length));
    } else if (platformID === 1 && encodingID === 0) {
      score = languageID === 0 ? 15 : 10;
      decoded = decodeLatin1(table.subarray(start, start + length));
    } else {
      continue;
    }

    const trimmed = decoded.replace(/\0/g, "").trim();
    if (!trimmed) continue;
    if (score > (bestScore.get(nameID) ?? 0)) {
      bestScore.set(nameID, score);
      names.set(nameID, trimmed);
    }
  }
  return names;
}

export function deriveVariableWeights(
  axis: { min: number; default?: number; max: number },
  namedVariations?: ReadonlyArray<{ name: string; weight: number }>,
): {
  weightRange: [number, number];
  defaultWeight: number;
  instances: FontNamedInstance[];
  defaultWeights: FontWeightMap;
} {
  const min = Math.max(1, Math.min(1000, Math.round(axis.min)));
  const max = Math.max(min, Math.min(1000, Math.round(axis.max)));
  const clamp = (value: number) => Math.max(min, Math.min(max, Math.round(value)));
  const def = clamp(axis.default ?? (min + max) / 2);

  const instances: FontNamedInstance[] = (namedVariations ?? [])
    .filter((item) => item.name.trim().length > 0 && Number.isFinite(item.weight))
    .map((item) => ({ name: item.name.trim(), weight: clamp(item.weight) }))
    .sort((a, b) => a.weight - b.weight);

  const findNamed = (patterns: readonly RegExp[]): number | null => {
    for (const pattern of patterns) {
      const hit = instances.find((item) =>
        pattern.test(item.name.replace(/[\s_-]+/g, "").toLowerCase()),
      );
      if (hit) return hit.weight;
    }
    return null;
  };

  const regular = findNamed([/^regular$/, /^normal$/, /^book$/, /^roman$/]) ?? def;
  const bold = findNamed([/^bold$/]) ?? clamp(regular + (max - regular) * 0.72);
  const light = findNamed([/^light$/]) ?? clamp(min + (regular - min) * 0.55);
  const medium = findNamed([/^medium$/]) ?? clamp(regular + (bold - regular) * 0.34);
  const semibold =
    findNamed([/^semibold$/, /^demibold$/]) ?? clamp(regular + (bold - regular) * 0.67);

  const ordered = [light, regular, medium, semibold, bold];
  for (let i = 1; i < ordered.length; i++) {
    if (ordered[i]! < ordered[i - 1]!) ordered[i] = ordered[i - 1]!;
  }

  return {
    weightRange: [min, max],
    defaultWeight: def,
    instances,
    defaultWeights: {
      light: ordered[0]!,
      regular: ordered[1]!,
      medium: ordered[2]!,
      semibold: ordered[3]!,
      bold: ordered[4]!,
    },
  };
}

function parseFvarWeightAxis(
  table: Uint8Array | undefined,
  names: ReadonlyMap<number, string>,
): ReturnType<typeof deriveVariableWeights> | null {
  if (!table || table.byteLength < 16) return null;
  const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
  const majorVersion = view.getUint16(0, false);
  const axesArrayOffset = view.getUint16(4, false);
  const axisCount = view.getUint16(8, false);
  const axisSize = view.getUint16(10, false);
  const instanceCount = view.getUint16(12, false);
  const instanceSize = view.getUint16(14, false);
  if (majorVersion !== 1 || axisCount === 0 || axisSize < 20) return null;
  if (axesArrayOffset + axisCount * axisSize > table.byteLength) return null;

  let wghtAxisIndex = -1;
  let minValue = 0;
  let defaultValue = 0;
  let maxValue = 0;

  for (let i = 0; i < axisCount; i++) {
    const rec = axesArrayOffset + i * axisSize;
    if (readTag(table, rec) === "wght") {
      wghtAxisIndex = i;
      minValue = view.getInt32(rec + 4, false) / 65536;
      defaultValue = view.getInt32(rec + 8, false) / 65536;
      maxValue = view.getInt32(rec + 12, false) / 65536;
      break;
    }
  }

  if (wghtAxisIndex === -1 || !(minValue < maxValue)) return null;

  const namedVariations: { name: string; weight: number }[] = [];
  const instancesStart = axesArrayOffset + axisCount * axisSize;
  const minInstanceSize = 4 + axisCount * 4;
  if (
    instanceCount > 0 &&
    instanceSize >= minInstanceSize &&
    instancesStart + instanceCount * instanceSize <= table.byteLength
  ) {
    for (let i = 0; i < instanceCount; i++) {
      const rec = instancesStart + i * instanceSize;
      const subfamilyNameID = view.getUint16(rec, false);
      const weight = view.getInt32(rec + 4 + wghtAxisIndex * 4, false) / 65536;
      const name = names.get(subfamilyNameID);
      if (name) namedVariations.push({ name, weight });
    }
  }

  return deriveVariableWeights(
    { min: minValue, default: defaultValue, max: maxValue },
    namedVariations,
  );
}

// Inspects TTF/OTF/WOFF2 metadata solely from `name` and `fvar` tables.
// Intentionally ignores `OS/2.usWeightClass` so static fonts are never misclassified as non-400 weights.
export function inspectFontBuffer(input: Uint8Array): InspectedFont {
  if (input.byteLength < 12) {
    throw new FontError("invalid_font", 400, "Font file is empty or truncated");
  }
  const sig = readTag(input, 0);
  let format: InspectedFont["format"];
  if (sig === "\x00\x01\x00\x00" || sig === "true") {
    format = "ttf";
  } else if (sig === "OTTO") {
    format = "otf";
  } else if (sig === "wOF2") {
    format = "woff2";
  } else {
    throw new FontError(
      "invalid_font",
      400,
      "Unsupported font format (expected TTF, OTF, or WOFF2)",
    );
  }

  const wanted = new Set(["name", "fvar"]);
  const tables =
    format === "woff2" ? extractWoff2Tables(input, wanted) : extractSfntTables(input, wanted);
  const names = parseNameTable(tables.get("name"));
  const familyName = (names.get(16) ?? names.get(1) ?? "").slice(0, 200);
  const variable = parseFvarWeightAxis(tables.get("fvar"), names);

  return {
    format,
    familyName,
    isVariable: Boolean(variable),
    weightRange: variable?.weightRange ?? null,
    defaultWeight: variable?.defaultWeight ?? null,
    defaultWeights: variable?.defaultWeights ?? null,
    instances: variable?.instances ?? [],
  };
}
