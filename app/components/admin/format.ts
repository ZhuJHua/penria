import { type Locale, t } from "#shared/i18n";
import type { CategoryRecord, CategoryTreeNode } from "~/utils/admin-api";

export const ALLOWED_IMAGE_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

export const ALLOWED_AUDIO_MIME = new Set([
  "audio/mpeg",
  "audio/mp4",
  "audio/x-m4a",
  "audio/ogg",
  "audio/wav",
  "audio/webm",
  "audio/aac",
]);

export const ALLOWED_VIDEO_MIME = new Set(["video/mp4", "video/webm", "video/ogg"]);

export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/avif";
export const AUDIO_ACCEPT =
  "audio/mpeg,audio/mp4,audio/ogg,audio/wav,audio/webm,audio/aac,.mp3,.m4a,.ogg,.wav,.webm,.aac";
export const VIDEO_ACCEPT = "video/mp4,video/webm,video/ogg,.mp4,.webm,.ogv";

export function getRichNodeLabels(locale: Locale) {
  return {
    audioTitlePlaceholder: t(locale, "editorAudioTitle"),
    audioArtistPlaceholder: t(locale, "editorAudioArtist"),
    audioReplace: t(locale, "editorAudioReplace"),
    audioCover: t(locale, "editorAudioCover"),
    audioClearCover: t(locale, "editorAudioClearCover"),
    videoCaptionPlaceholder: t(locale, "editorVideoCaption"),
    videoPoster: t(locale, "editorVideoPoster"),
    videoClearPoster: t(locale, "editorVideoClearPoster"),
    videoReplace: t(locale, "editorVideoReplace"),
    detailsDefaultOpen: t(locale, "editorDetailsDefaultOpen"),
    detailsSummaryPlaceholder: t(locale, "editorDetailsSummary"),
    tabsAdd: t(locale, "editorTabsAdd"),
    tabsRenamePrompt: t(locale, "editorTabsRename"),
    tabsDelete: t(locale, "editorTabsDelete"),
    tabsMoveLeft: t(locale, "editorTabsMoveLeft"),
    tabsMoveRight: t(locale, "editorTabsMoveRight"),
    columnsTwo: t(locale, "editorColumnsTwo"),
    columnsThree: t(locale, "editorColumnsThree"),
    columnsSwap: t(locale, "editorColumnsSwap"),
  };
}

const ASCII_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TAXONOMY_SLUG_RE = /^[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*$/u;
const SHORT_ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export function isValidSlug(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 120 && ASCII_SLUG_RE.test(trimmed);
}

export function isValidTaxonomySlug(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 120 && TAXONOMY_SLUG_RE.test(trimmed);
}

export function generateShortIdSlug(length = 8): string {
  const maxByte = Math.floor(256 / SHORT_ID_ALPHABET.length) * SHORT_ID_ALPHABET.length;
  const buf = new Uint8Array(length * 2);
  let out = "";
  while (out.length < length) {
    crypto.getRandomValues(buf);
    for (const byte of buf) {
      if (byte < maxByte) {
        out += SHORT_ID_ALPHABET[byte % SHORT_ID_ALPHABET.length];
        if (out.length === length) break;
      }
    }
  }
  return out;
}

export function createIdempotencyKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function toDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromDatetimeLocal(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function isScheduledTime(datetimeLocal: string): boolean {
  const iso = fromDatetimeLocal(datetimeLocal);
  return iso !== null && new Date(iso).getTime() > Date.now();
}

export function formatLocalDateTime(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function parseBlockedWords(raw: string): string[] {
  const seen = new Set<string>();
  const words: string[] = [];
  for (const part of raw.split(/[\n,，]+/)) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    words.push(clean);
  }
  return words;
}

export function summarizeUserAgent(ua: string | null, locale: Locale): string {
  if (!ua) return t(locale, "unknownDevice");
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : t(locale, "browser");
  const os = /Mac OS X/.test(ua)
    ? "macOS"
    : /Windows/.test(ua)
      ? "Windows"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Android/.test(ua)
          ? "Android"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} · ${os}` : browser;
}

export interface FlattenedCategoryOption {
  id: string;
  name: string;
  label: string;
  pathLabel: string;
  depth: number;
}

export function flattenCategoryTree(
  nodes: readonly CategoryTreeNode[],
  depth = 0,
  ancestors: readonly string[] = [],
): FlattenedCategoryOption[] {
  const out: FlattenedCategoryOption[] = [];
  for (const node of nodes) {
    const trail = [...ancestors, node.name];
    out.push({
      id: node.id,
      name: node.name,
      label: `${"\u3000".repeat(depth)}${node.name}`,
      pathLabel: trail.join(" / "),
      depth,
    });
    if (node.children.length > 0) {
      out.push(...flattenCategoryTree(node.children, depth + 1, trail));
    }
  }
  return out;
}

export function collectCategoryBranchIds(
  categories: readonly CategoryRecord[],
  rootId: string,
): Set<string> {
  const ids = new Set<string>([rootId]);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const cat of categories) {
      if (cat.parentId && ids.has(cat.parentId) && !ids.has(cat.id)) {
        ids.add(cat.id);
        expanded = true;
      }
    }
  }
  return ids;
}

export function getCategorySubtreeHeight(
  categories: readonly CategoryRecord[],
  rootId: string,
): number {
  let maxDepth = 0;
  const walk = (id: string, d: number) => {
    if (d > maxDepth) maxDepth = d;
    for (const cat of categories) {
      if (cat.parentId === id) walk(cat.id, d + 1);
    }
  };
  walk(rootId, 0);
  return maxDepth;
}

export function isValidSchemeUrl(
  raw: string,
  schemes: readonly string[],
  strictOrigin = false,
): boolean {
  try {
    const parsed = new URL(raw.trim());
    if (!schemes.includes(parsed.protocol) || !parsed.hostname) return false;
    if (strictOrigin) {
      return !parsed.username && !parsed.password && !parsed.search && !parsed.hash;
    }
    return true;
  } catch {
    return false;
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function isPasskeyCancelledError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const obj = error as { name?: unknown; code?: unknown; message?: unknown };
  if (obj.name === "NotAllowedError" || obj.name === "AbortError") return true;
  if (typeof obj.code === "string" && /cancel|abort|not_allowed/i.test(obj.code)) return true;
  if (
    typeof obj.message === "string" &&
    /cancel|abort|notallowed|timed out|declin|dismiss/i.test(obj.message)
  ) {
    return true;
  }
  return false;
}

export function isNetworkError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (!error || typeof error !== "object") return false;
  const msg = (error as { message?: unknown }).message;
  return (
    typeof msg === "string" &&
    /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(msg)
  );
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}
