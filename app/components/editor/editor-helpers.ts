import { onBeforeUnmount, ref } from "vue";
import type { RichNodeLabels } from "#shared/editor/tiptap";
import { type Locale, t } from "#shared/i18n";
import { useAdminLocale } from "~/composables/useAdminLocale";
import type { CategoryTreeNode } from "~/utils/admin-api";

export type FeedbackTone = "info" | "success" | "warning" | "error";

export const EDITOR_UI = {
  desk: "min-w-0 max-w-[920px] mx-auto",
  button:
    "inline-flex items-center justify-center gap-[7px] rounded-[2px] border border-hairline bg-paper text-ink px-3 py-1.5 min-h-[44px] md:min-h-[36px] font-sans font-ui-medium text-[14px] leading-[1.55] tracking-[0.02em] no-underline transition-[transform,color,background-color,border-color] duration-[var(--ink-fast)] ease-ink hover:not-disabled:bg-inset active:not-disabled:scale-[0.985] disabled:text-metadata disabled:bg-inset disabled:border-hairline",
  buttonPrimary:
    "inline-flex items-center justify-center gap-[7px] rounded-[2px] border border-ink bg-ink text-paper px-3 py-1.5 min-h-[44px] md:min-h-[36px] font-sans font-ui-semibold text-[14px] leading-[1.55] tracking-[0.02em] no-underline transition-[transform,color,background-color,border-color] duration-[var(--ink-fast)] ease-ink hover:not-disabled:bg-secondary hover:not-disabled:border-secondary hover:not-disabled:text-paper active:not-disabled:scale-[0.985] disabled:text-metadata disabled:bg-inset disabled:border-hairline",
  buttonDanger:
    "inline-flex items-center justify-center gap-[7px] rounded-[2px] border border-danger-edge bg-paper text-danger px-3 py-1.5 min-h-[44px] md:min-h-[36px] font-sans font-ui-medium text-[14px] leading-[1.55] tracking-[0.02em] no-underline transition-[transform,color,background-color,border-color] duration-[var(--ink-fast)] ease-ink hover:not-disabled:bg-danger-bg hover:not-disabled:border-danger-edge hover:not-disabled:text-danger active:not-disabled:scale-[0.985] disabled:text-metadata disabled:bg-inset disabled:border-hairline",
  buttonDangerPrimary:
    "inline-flex items-center justify-center gap-[7px] rounded-[2px] border border-danger-edge bg-danger-bg text-danger px-3 py-1.5 min-h-[44px] md:min-h-[36px] font-sans font-ui-semibold text-[14px] leading-[1.55] tracking-[0.02em] no-underline transition-[transform,color,background-color,border-color] duration-[var(--ink-fast)] ease-ink hover:not-disabled:bg-danger-bg hover:not-disabled:border-danger-edge hover:not-disabled:text-danger active:not-disabled:scale-[0.985] disabled:text-metadata disabled:bg-inset disabled:border-hairline",
  actionButton:
    "inline-flex items-center justify-center gap-[7px] rounded-[2px] border border-hairline bg-paper text-ink px-2.5 py-[5px] min-h-[38px] text-[13.5px] md:px-3 md:py-1.5 md:min-h-[36px] md:text-[14px] font-sans font-ui-medium leading-[1.55] tracking-[0.02em] no-underline transition-[transform,color,background-color,border-color] duration-[var(--ink-fast)] ease-ink hover:not-disabled:bg-inset active:not-disabled:scale-[0.985] disabled:text-metadata disabled:bg-inset disabled:border-hairline",
  actionButtonPrimary:
    "inline-flex items-center justify-center gap-[7px] rounded-[2px] border border-ink bg-ink text-paper px-2.5 py-[5px] min-h-[38px] text-[13.5px] md:px-3 md:py-1.5 md:min-h-[36px] md:text-[14px] font-sans font-ui-semibold leading-[1.55] tracking-[0.02em] no-underline transition-[transform,color,background-color,border-color] duration-[var(--ink-fast)] ease-ink hover:not-disabled:bg-secondary hover:not-disabled:border-secondary hover:not-disabled:text-paper active:not-disabled:scale-[0.985] disabled:text-metadata disabled:bg-inset disabled:border-hairline",
  toolButton:
    "inline-flex flex-none items-center justify-center gap-1.5 rounded-[2px] border border-transparent bg-paper text-ink px-2 py-1.5 min-w-[40px] min-h-[40px] md:min-w-[34px] md:min-h-[36px] font-sans font-ui-medium text-[14px] leading-[1.55] tracking-[0.02em] transition-[transform,color,background-color,border-color] duration-[var(--ink-fast)] ease-ink hover:not-disabled:bg-inset active:not-disabled:scale-[0.985] aria-pressed:bg-inset aria-pressed:border-hairline aria-pressed:text-ink disabled:text-metadata disabled:bg-inset disabled:border-transparent",
  bubbleButton:
    "inline-flex flex-none items-center justify-center gap-1.5 rounded-[2px] border border-transparent bg-paper text-ink px-2 py-1 min-w-[34px] min-h-[34px] font-sans font-ui-medium text-[14px] leading-[1.55] transition-[transform,color,background-color,border-color] duration-[var(--ink-fast)] ease-ink hover:not-disabled:bg-inset active:not-disabled:scale-[0.985] aria-pressed:bg-inset aria-pressed:border-hairline aria-pressed:text-ink",
  quiet:
    "inline-flex items-center justify-center gap-1.5 min-h-[34px] p-0 border-0 bg-transparent text-secondary font-sans font-ui-medium text-[14px] leading-[1.5] tracking-[0.02em] no-underline transition-colors duration-[var(--ink-fast)] ease-ink hover:not-disabled:text-ink hover:not-disabled:underline disabled:opacity-50",
  iconButton:
    "inline-flex items-center justify-center size-10 md:w-8 md:min-h-[36px] md:h-auto p-0 border-0 rounded-[2px] bg-transparent text-secondary transition-colors duration-[var(--ink-fast)] ease-ink hover:not-disabled:bg-inset hover:not-disabled:text-ink",
  filter:
    "inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[36px] px-2.5 py-1 border border-hairline rounded-[2px] max-w-full text-start text-secondary text-[14px] font-ui-medium tracking-[0.02em] [overflow-wrap:anywhere] transition-[transform,color,background-color,border-color] duration-[var(--ink-fast)] ease-ink hover:not-disabled:bg-inset active:not-disabled:scale-[0.985] aria-pressed:bg-inset aria-pressed:border-hairline aria-pressed:text-ink aria-pressed:font-ui-semibold",
  input:
    "w-full min-w-0 max-w-full px-2.5 py-2 border border-hairline rounded-[2px] bg-paper text-ink min-h-[42px] transition-colors duration-[var(--ink-theme)] ease-out focus:border-secondary aria-invalid:border-danger-accent",
  textarea:
    "w-full min-w-0 max-w-full px-2.5 py-2 border border-hairline rounded-[2px] bg-paper text-ink min-h-[88px] resize-y transition-colors duration-[var(--ink-theme)] ease-out focus:border-secondary aria-invalid:border-danger-accent",
  field: "grid gap-2 content-start min-w-0",
  fieldLabel: "inline-flex items-center gap-1.5 text-[14px] text-secondary font-ui-medium",
  fieldLine: "flex flex-wrap md:flex-nowrap min-w-0 items-center gap-2",
  checkline: "flex items-start gap-2 text-[15px] cursor-pointer",
  checkbox: "mt-[0.42em] size-[1em] shrink-0 accent-ink",
  meta: "text-metadata font-sans font-ui-regular text-[13px] leading-[1.65] tabular-nums tracking-normal",
  feedbackError:
    "flex items-start gap-1.5 px-3 py-2 border border-danger-line bg-danger-bg text-danger text-[14px] [overflow-wrap:anywhere]",
  surfaceInset: "bg-inset border border-hairline rounded-[2px] px-4 py-3.5",
  menuPanel:
    "absolute top-[calc(100%+4px)] z-[18] min-w-[180px] max-w-[min(260px,calc(100vw-24px))] p-1 bg-paper border border-hairline rounded-[3px] shadow-[0_8px_24px_rgb(25_25_23/12%)] grid gap-0.5",
  menuItem:
    "flex items-center gap-2 w-full min-h-[42px] md:min-h-[36px] px-2.5 py-1.5 border-0 rounded-[2px] bg-transparent text-ink font-sans font-ui-medium text-[14px] leading-[1.45] text-start no-underline transition-colors duration-[var(--ink-fast)] ease-ink hover:not-disabled:bg-inset disabled:text-metadata disabled:opacity-65",
  menuItemDanger:
    "flex items-center gap-2 w-full min-h-[42px] md:min-h-[36px] px-2.5 py-1.5 border-0 rounded-[2px] bg-transparent text-danger font-sans font-ui-medium text-[14px] leading-[1.45] text-start no-underline transition-colors duration-[var(--ink-fast)] ease-ink hover:not-disabled:bg-danger-bg hover:not-disabled:text-danger disabled:text-metadata disabled:opacity-65",
  titleInput:
    "block w-full border-0 p-0 bg-transparent resize-none overflow-y-hidden text-ink font-serif font-reading-semibold text-[clamp(26px,5vw+7px,36px)] leading-[1.3] md:leading-[1.25] tracking-normal mb-3 [overflow-wrap:anywhere]",
  pageTitle:
    "font-serif font-reading-semibold text-[clamp(26px,5vw+7px,36px)] leading-[1.3] md:leading-[1.25] tracking-normal [overflow-wrap:anywhere]",
  toast:
    "toast fixed z-[24] end-[var(--gutter)] bottom-6 max-w-[calc(100%-2*var(--gutter))] bg-ink text-paper px-3.5 py-[9px] text-[14px] [overflow-wrap:anywhere] animate-[ink-toast-in_var(--ink-page)_var(--ink-ease)_both] data-[tone]:flex data-[tone]:items-start data-[tone]:gap-1.5 data-[tone]:border data-[tone]:border-feedback-line data-[tone]:bg-feedback-bg data-[tone]:text-feedback-text",
} as const;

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
  return useAdminLocale().locale;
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
