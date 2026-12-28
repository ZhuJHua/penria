import { type Locale, t } from "#shared/i18n/admin";

export {
  ALLOWED_AUDIO_MIME,
  ALLOWED_IMAGE_MIME,
  ALLOWED_VIDEO_MIME,
  AUDIO_ACCEPT,
  collectCategoryBranchIds,
  copyToClipboard,
  createIdempotencyKey,
  type FlattenedCategoryOption,
  flattenCategoryTree,
  formatByteSize,
  formatLocalDateTime,
  fromDatetimeLocal,
  generateShortIdSlug,
  getCategorySubtreeHeight,
  IMAGE_ACCEPT,
  isScheduledTime,
  isValidSchemeUrl,
  prefersReducedMotion,
  toDatetimeLocal,
  VIDEO_ACCEPT,
} from "~/utils/format";
export { isSafeLinkUrl, isValidSlug, isValidTaxonomySlug } from "~/utils/validation";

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
