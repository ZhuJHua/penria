import { computed, onBeforeUnmount, ref } from "vue";
import type { RichNodeLabels } from "#shared/editor/tiptap";
import { type Locale, parseLocale, t } from "#shared/i18n";
import { LOCALE_COOKIE } from "#shared/lib/site";
import type { CategoryTreeNode } from "~/utils/admin-api";

export type FeedbackTone = "info" | "success" | "warning" | "error";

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

export function getRichNodeLabels(locale: Locale): RichNodeLabels {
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
const SHORT_ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export function isValidSlug(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 120 && ASCII_SLUG_RE.test(trimmed);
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

export function isSafeLinkUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    const parsed = new URL(trimmed);
    return ["http:", "https:", "mailto:"].includes(parsed.protocol);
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

export function getFieldDescribedBy(
  id: string,
  options: { hint?: boolean; error?: boolean },
): string | undefined {
  const ids: string[] = [];
  if (options.hint) ids.push(`${id}-hint`);
  if (options.error) ids.push(`${id}-error`);
  return ids.length > 0 ? ids.join(" ") : undefined;
}

export function useEditorLocale() {
  const cookie = useCookie<string | null>(LOCALE_COOKIE, { default: () => null });
  return computed<Locale>(() => {
    if (cookie.value) return parseLocale(cookie.value);
    if (import.meta.client) {
      return parseLocale(document.documentElement.lang, "zh-CN");
    }
    return "zh-CN";
  });
}

export interface EditorToastState {
  message: string;
  tone?: FeedbackTone;
}

export function useEditorToast() {
  const toastState = ref<EditorToastState | null>(null);
  let timer: ReturnType<typeof setTimeout> | null = null;

  function toast(message: string, tone?: FeedbackTone) {
    toastState.value = { message, tone };
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      toastState.value = null;
      timer = null;
    }, 3200);
  }

  onBeforeUnmount(() => {
    if (timer) clearTimeout(timer);
  });

  return { toastState, toast };
}
