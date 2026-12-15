import { formatIsoDate, interpolate } from "./format";

export { formatIsoDate };

import en from "./en.json";
import zhCN from "./zh-CN.json";

export type Locale = "zh-CN" | "en";
export type MessageKey = keyof typeof zhCN;

const MESSAGES: Record<Locale, Record<MessageKey, string>> = {
  "zh-CN": zhCN,
  en,
};

export function parseLocale(raw: string | null | undefined, fallback: Locale = "zh-CN"): Locale {
  if (raw === "en") return "en";
  if (raw === "zh-CN" || raw === "zh") return "zh-CN";
  return fallback;
}

export function t(locale: Locale, key: MessageKey): string {
  return MESSAGES[locale][key];
}

export function tf(
  locale: Locale,
  key: MessageKey,
  params: Record<string, string | number>,
): string {
  return interpolate(t(locale, key), params);
}

export function formatMonthDay(input: string | Date): string {
  return formatIsoDate(input).slice(5);
}

export function formatArchiveMonth(year: string, month: string, locale: Locale): string {
  if (locale === "zh-CN") {
    return tf(locale, "archiveMonthLabel", { month: String(Number(month)) });
  }
  const parsed = new Date(`${year}-${month.padStart(2, "0")}-01T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return month;
  return new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(parsed);
}

export function detectTextLang(text: string, fallback: Locale = "zh-CN"): Locale {
  return /\p{Script=Han}/u.test(text) ? "zh-CN" : text.trim() ? "en" : fallback;
}

export function formatRunningDays(
  startedAt: string,
  locale: Locale,
  now = new Date(),
): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startedAt.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const start = new Date(Date.UTC(year, month - 1, day));
  if (
    start.getUTCFullYear() !== year ||
    start.getUTCMonth() !== month - 1 ||
    start.getUTCDate() !== day
  ) {
    return null;
  }
  const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const totalDays = Math.floor((todayMs - start.getTime()) / 86_400_000);
  if (totalDays < 0) return null;
  const years = Math.floor(totalDays / 365);
  const days = totalDays % 365;
  if (years === 0) return tf(locale, "siteInfoDaysOnly", { days });
  if (days === 0) return tf(locale, "siteInfoYearsOnly", { years });
  return tf(locale, "siteInfoYearsDays", { years, days });
}

export function formatRelativeActivity(
  iso: string | Date | null | undefined,
  locale: Locale,
  now = new Date(),
): string | null {
  if (!iso) return null;
  const date = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return null;
  const diffMs = Math.max(0, now.getTime() - date.getTime());
  const hours = Math.floor(diffMs / 3_600_000);
  if (hours < 1) return t(locale, "siteInfoJustNow");
  if (hours < 24) return tf(locale, "siteInfoHoursAgo", { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 30) return tf(locale, "siteInfoDaysAgo", { count: days });
  if (days < 365)
    return tf(locale, "siteInfoMonthsAgo", { count: Math.max(1, Math.floor(days / 30)) });
  return tf(locale, "siteInfoYearsAgo", { count: Math.floor(days / 365) });
}

// Pass only the active language's comment and like strings through the island boundary.
const engagementKeys = [
  "likesCount",
  "commentsCount",
  "like",
  "liked",
  "errorGeneric",
  "visitorStatusLoadFailed",
  "visitorReloadStatus",
  "retry",
  "loading",
  "letterNameRequired",
  "letterEmailRequired",
  "letterEmailInvalid",
  "letterWebsiteInvalid",
  "letterBodyRequired",
  "letterTurnstileError",
  "letterSentForReview",
  "letterPublished",
  "letterTokenRefreshed",
  "letterRateLimitedWait",
  "letterRateLimited",
  "lettersClosed",
  "letterAuthorBadge",
  "letterPendingSelf",
  "letterReply",
  "lettersTitle",
  "lettersEmpty",
  "letterReplyingTo",
  "letterCancelReply",
  "letterName",
  "letterEmail",
  "letterWebsite",
  "letterBody",
  "letterSending",
  "letterSend",
] as const satisfies readonly MessageKey[];

export type EngagementMessages = Record<(typeof engagementKeys)[number], string>;

export function engagementMessages(locale: Locale) {
  return Object.fromEntries(
    engagementKeys.map((key) => [key, t(locale, key)]),
  ) as EngagementMessages;
}
