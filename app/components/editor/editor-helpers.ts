import type { Locale } from "#shared/i18n/admin";

export const EDITOR_UI = {
  desk: "min-w-0 max-w-[1200px] mx-auto",
  titleInput:
    "block w-full min-h-0 border-0 rounded-none p-0 bg-transparent disabled:bg-transparent focus:border-0 resize-none overflow-y-hidden text-ink font-serif font-reading-semibold text-heading-page! leading-[1.3] md:leading-[1.25] tracking-normal mb-3 [overflow-wrap:anywhere]",
} as const;

export function joinList(locale: Locale, parts: readonly string[]): string {
  return parts.join(locale === "zh-CN" ? "、" : ", ");
}
