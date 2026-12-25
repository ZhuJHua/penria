import type { MessageKey } from "../i18n";
import type { SiteMotifSettings } from "../schema";
import { lunarToUtcDayNumber, toUtcDayNumber } from "./lunar";

export const MOTIF_IDS = ["christmas", "spring-festival", "dragon-boat", "mid-autumn"] as const;
export type MotifId = (typeof MOTIF_IDS)[number];

export const DEFAULT_SITE_MOTIF: SiteMotifSettings = {
  mode: "auto",
  motif: "christmas",
  density: "balanced",
  greeting: "",
  expiresAt: "",
};

export type MotifScheduleRule =
  | { kind: "solar"; startMonthDay: string; endMonthDay: string }
  | { kind: "lunar"; month: number; day: number; beforeDays?: number; afterDays?: number };

export interface MotifDescriptor {
  id: MotifId;
  labelKey: MessageKey;
  windowHintKey: MessageKey;
  defaultGreetingKey: MessageKey;
  schedule: MotifScheduleRule;
  /** Theme-aware CSS color expression (resolves light/dark via root CSS tokens before hydration). */
  color: string;
}

export const MOTIF_CATALOG: Readonly<Record<MotifId, MotifDescriptor>> = {
  christmas: {
    id: "christmas",
    labelKey: "motif_christmas",
    windowHintKey: "motifWindow_christmas",
    defaultGreetingKey: "motifGreeting_christmas",
    schedule: { kind: "solar", startMonthDay: "12-24", endMonthDay: "12-26" },
    color: "var(--jade11)",
  },
  "spring-festival": {
    id: "spring-festival",
    labelKey: "motif_spring-festival",
    windowHintKey: "motifWindow_spring-festival",
    defaultGreetingKey: "motifGreeting_spring-festival",
    schedule: { kind: "lunar", month: 1, day: 1, beforeDays: 1, afterDays: 4 },
    color: "var(--red11)",
  },
  "dragon-boat": {
    id: "dragon-boat",
    labelKey: "motif_dragon-boat",
    windowHintKey: "motifWindow_dragon-boat",
    defaultGreetingKey: "motifGreeting_dragon-boat",
    schedule: { kind: "lunar", month: 5, day: 5, beforeDays: 1, afterDays: 1 },
    color: "var(--jade11)",
  },
  "mid-autumn": {
    id: "mid-autumn",
    labelKey: "motif_mid-autumn",
    windowHintKey: "motifWindow_mid-autumn",
    defaultGreetingKey: "motifGreeting_mid-autumn",
    schedule: { kind: "lunar", month: 8, day: 15, beforeDays: 1, afterDays: 1 },
    color: "var(--amber11)",
  },
};

export const MOTIF_LIST: readonly MotifDescriptor[] = MOTIF_IDS.map((id) => MOTIF_CATALOG[id]);

const DAY_MS = 86_400_000;

function isMonthDayInRange(monthDay: string, start: string, end: string): boolean {
  return start <= end ? monthDay >= start && monthDay <= end : monthDay >= start || monthDay <= end;
}

export function matchesMotifSchedule(
  rule: MotifScheduleRule,
  year: number,
  month: number,
  day: number,
): boolean {
  if (rule.kind === "solar") {
    const monthDay = `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return isMonthDayInRange(monthDay, rule.startMonthDay, rule.endMonthDay);
  }
  const targetDay = toUtcDayNumber(year, month, day);
  const before = rule.beforeDays ?? 0;
  const after = rule.afterDays ?? 0;
  for (let ly = year - 1; ly <= year + 1; ly++) {
    const anchor = lunarToUtcDayNumber(ly, rule.month, rule.day);
    if (anchor !== null && targetDay >= anchor - before && targetDay <= anchor + after) {
      return true;
    }
  }
  return false;
}

export function resolveActiveMotif(
  settings: SiteMotifSettings | null | undefined,
  now: Date = new Date(),
  utcOffsetMinutes = 480,
): MotifId | null {
  if (!settings || settings.mode === "off") return null;

  // Evaluate calendar dates at a fixed UTC offset (default UTC+8) so SSR and client agree deterministically.
  const shifted = new Date(now.getTime() + utcOffsetMinutes * 60_000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();

  if (settings.mode === "manual") {
    const isoDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (settings.expiresAt && isoDate > settings.expiresAt) return null;
    return settings.motif;
  }

  for (const descriptor of MOTIF_LIST) {
    if (matchesMotifSchedule(descriptor.schedule, year, month, day)) {
      return descriptor.id;
    }
  }
  return null;
}

export function msUntilNextMotifDay(now: Date = new Date(), utcOffsetMinutes = 480): number {
  const shiftedMs = now.getTime() + utcOffsetMinutes * 60_000;
  const elapsedInDay = ((shiftedMs % DAY_MS) + DAY_MS) % DAY_MS;
  return DAY_MS - elapsedInDay + 1_000;
}

export function buildMotifCssVars(motifId: MotifId | null): Record<string, string> {
  if (!motifId) return {};
  return { "--motif-primary": MOTIF_CATALOG[motifId].color };
}
