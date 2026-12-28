import enAdmin from "./en.admin.json";
import en from "./en.json";
import { interpolate } from "./format";
import type { Locale, MessageKey as PublicMessageKey } from "./index";
import zhCNAdmin from "./zh-CN.admin.json";
import zhCN from "./zh-CN.json";

export * from "./index";

/** Admin, setup, and editor copy lives apart so public pages never download it. */
export type MessageKey = PublicMessageKey | keyof typeof zhCNAdmin;

const MESSAGES: Record<Locale, Record<MessageKey, string>> = {
  "zh-CN": { ...zhCN, ...zhCNAdmin },
  en: { ...en, ...enAdmin },
};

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
