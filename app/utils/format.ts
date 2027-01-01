import type { CategorySummary, CategoryTreeNode } from "#shared/contracts";
import type { Locale } from "#shared/i18n";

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

const SHORT_ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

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
  categories: readonly CategorySummary[],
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
  categories: readonly CategorySummary[],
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
    // Plain-HTTP origins have no Clipboard API.
    const focused = document.activeElement;
    const area = document.createElement("textarea");
    area.value = text;
    area.readOnly = true;
    area.style.cssText = "position:fixed;top:0;opacity:0";
    document.body.append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
    return copied;
  }
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}
