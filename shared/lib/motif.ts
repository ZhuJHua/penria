import type { MessageKey } from "../i18n";
import { MOTIF_IDS, type MotifId, type SiteMotifSettings } from "../schema";

export const DEFAULT_SITE_MOTIF: SiteMotifSettings = {
  mode: "auto",
  motif: "christmas",
  density: "balanced",
  greeting: "",
  expiresAt: "",
};

export type MotifScheduleRule =
  | { kind: "solar"; startMonthDay: string; endMonthDay: string }
  | { kind: "lunar-windows"; windowsByYear: Readonly<Record<number, readonly [string, string]>> };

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
    schedule: {
      kind: "lunar-windows",
      windowsByYear: {
        2025: ["01-28", "02-02"],
        2026: ["02-16", "02-21"],
        2027: ["02-05", "02-10"],
        2028: ["01-25", "01-30"],
        2029: ["02-12", "02-17"],
        2030: ["02-02", "02-07"],
        2031: ["01-22", "01-27"],
        2032: ["02-10", "02-15"],
        2033: ["01-30", "02-04"],
        2034: ["02-18", "02-23"],
        2035: ["02-07", "02-12"],
        2036: ["01-27", "02-01"],
      },
    },
    color: "var(--red11)",
  },
  "dragon-boat": {
    id: "dragon-boat",
    labelKey: "motif_dragon-boat",
    windowHintKey: "motifWindow_dragon-boat",
    defaultGreetingKey: "motifGreeting_dragon-boat",
    schedule: {
      kind: "lunar-windows",
      windowsByYear: {
        2025: ["05-30", "06-01"],
        2026: ["06-18", "06-20"],
        2027: ["06-08", "06-10"],
        2028: ["05-27", "05-29"],
        2029: ["06-15", "06-17"],
        2030: ["06-04", "06-06"],
        2031: ["06-23", "06-25"],
        2032: ["06-11", "06-13"],
        2033: ["05-31", "06-02"],
        2034: ["06-19", "06-21"],
        2035: ["06-09", "06-11"],
        2036: ["05-29", "05-31"],
      },
    },
    color: "var(--jade11)",
  },
  "mid-autumn": {
    id: "mid-autumn",
    labelKey: "motif_mid-autumn",
    windowHintKey: "motifWindow_mid-autumn",
    defaultGreetingKey: "motifGreeting_mid-autumn",
    schedule: {
      kind: "lunar-windows",
      windowsByYear: {
        2025: ["10-05", "10-07"],
        2026: ["09-24", "09-26"],
        2027: ["09-14", "09-16"],
        2028: ["10-02", "10-04"],
        2029: ["09-21", "09-23"],
        2030: ["09-11", "09-13"],
        2031: ["09-30", "10-02"],
        2032: ["09-18", "09-20"],
        2033: ["09-07", "09-09"],
        2034: ["09-26", "09-28"],
        2035: ["09-15", "09-17"],
        2036: ["10-03", "10-05"],
      },
    },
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
  monthDay: string,
): boolean {
  if (rule.kind === "solar") {
    return isMonthDayInRange(monthDay, rule.startMonthDay, rule.endMonthDay);
  }
  const range = rule.windowsByYear[year];
  return range ? isMonthDayInRange(monthDay, range[0], range[1]) : false;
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
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  const monthDay = `${month}-${day}`;

  if (settings.mode === "manual") {
    if (settings.expiresAt && `${year}-${monthDay}` > settings.expiresAt) return null;
    return settings.motif;
  }

  for (const descriptor of MOTIF_LIST) {
    if (matchesMotifSchedule(descriptor.schedule, year, monthDay)) {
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
