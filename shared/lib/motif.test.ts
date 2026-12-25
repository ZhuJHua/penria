import { describe, expect, it } from "vitest";
import { t } from "../i18n";
import { MOTIF_IDS } from "../schema";
import {
  buildMotifCssVars,
  DEFAULT_SITE_MOTIF,
  MOTIF_CATALOG,
  MOTIF_LIST,
  matchesMotifSchedule,
  msUntilNextMotifDay,
  resolveActiveMotif,
} from "./motif";

describe("seasonal motif catalog & resolver", () => {
  it("exposes catalog entries for every MotifId with valid i18n keys", () => {
    expect(MOTIF_LIST.map((d) => d.id)).toEqual([...MOTIF_IDS]);
    for (const id of MOTIF_IDS) {
      const desc = MOTIF_CATALOG[id];
      expect(desc.id).toBe(id);
      expect(t("zh-CN", desc.labelKey).length).toBeGreaterThan(0);
      expect(t("en", desc.labelKey).length).toBeGreaterThan(0);
      expect(t("zh-CN", desc.windowHintKey).length).toBeGreaterThan(0);
      expect(t("en", desc.windowHintKey).length).toBeGreaterThan(0);
      expect(t("zh-CN", desc.defaultGreetingKey).length).toBeGreaterThan(0);
      expect(t("en", desc.defaultGreetingKey).length).toBeGreaterThan(0);
    }
  });

  it("supports solar cross-year ranges and lunar rules crossing solar year boundaries", () => {
    const crossYear = { kind: "solar" as const, startMonthDay: "12-30", endMonthDay: "01-02" };
    expect(matchesMotifSchedule(crossYear, 2026, 12, 29)).toBe(false);
    expect(matchesMotifSchedule(crossYear, 2026, 12, 30)).toBe(true);
    expect(matchesMotifSchedule(crossYear, 2026, 12, 31)).toBe(true);
    expect(matchesMotifSchedule(crossYear, 2027, 1, 1)).toBe(true);
    expect(matchesMotifSchedule(crossYear, 2027, 1, 2)).toBe(true);
    expect(matchesMotifSchedule(crossYear, 2027, 1, 3)).toBe(false);

    // Laba (lunar 12/8 of lunar year 2025) falls in Gregorian Jan 2026 (2026-01-26)
    const laba = { kind: "lunar" as const, month: 12, day: 8 };
    expect(matchesMotifSchedule(laba, 2026, 1, 25)).toBe(false);
    expect(matchesMotifSchedule(laba, 2026, 1, 26)).toBe(true);
    expect(matchesMotifSchedule(laba, 2026, 1, 27)).toBe(false);
  });

  it("resolves auto calendar windows accurately across solar and lunar holidays in UTC+8 (1901–2099)", () => {
    // Christmas: Dec 24-26 in UTC+8
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-12-23T15:59:59Z"))).toBeNull();
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-12-23T16:00:00Z"))).toBe(
      "christmas",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-12-26T15:59:59Z"))).toBe(
      "christmas",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-12-26T16:00:00Z"))).toBeNull();

    // Spring Festival 2026 (29-day 12th month): Feb 16 (除夕) - Feb 21 (初五)
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-02-15T12:00:00Z"))).toBeNull();
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-02-16T04:00:00Z"))).toBe(
      "spring-festival",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-02-21T04:00:00Z"))).toBe(
      "spring-festival",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-02-22T04:00:00Z"))).toBeNull();

    // Spring Festival 2030 (30-day 12th month): Feb 2 (除夕) - Feb 7 (初五)
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2030-02-01T12:00:00Z"))).toBeNull();
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2030-02-02T04:00:00Z"))).toBe(
      "spring-festival",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2030-02-07T04:00:00Z"))).toBe(
      "spring-festival",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2030-02-08T04:00:00Z"))).toBeNull();

    // Dragon Boat 2026: Jun 18 - Jun 20; 2028 leap 5th month (Jun 27) must NOT trigger
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-06-17T12:00:00Z"))).toBeNull();
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-06-19T04:00:00Z"))).toBe(
      "dragon-boat",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-06-21T04:00:00Z"))).toBeNull();
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2028-05-28T04:00:00Z"))).toBe(
      "dragon-boat",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2028-06-27T04:00:00Z"))).toBeNull();

    // Mid-Autumn 2026: Sep 24 - Sep 26
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-09-23T12:00:00Z"))).toBeNull();
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-09-25T04:00:00Z"))).toBe(
      "mid-autumn",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-09-27T04:00:00Z"))).toBeNull();

    // Long-horizon coverage (2040 works via bit-packed lunar table; >2099 gracefully falls back to solar-only)
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2040-02-12T04:00:00Z"))).toBe(
      "spring-festival",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2040-06-14T04:00:00Z"))).toBe(
      "dragon-boat",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2040-09-20T04:00:00Z"))).toBe(
      "mid-autumn",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2150-02-12T04:00:00Z"))).toBeNull();
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2150-12-25T04:00:00Z"))).toBe(
      "christmas",
    );
  });

  it("handles off, null/undefined, and manual mode with optional expiresAt", () => {
    expect(resolveActiveMotif(null, new Date("2026-12-25T04:00:00Z"))).toBeNull();
    expect(resolveActiveMotif(undefined, new Date("2026-12-25T04:00:00Z"))).toBeNull();
    expect(
      resolveActiveMotif({ ...DEFAULT_SITE_MOTIF, mode: "off" }, new Date("2026-12-25T04:00:00Z")),
    ).toBeNull();

    const pinned = {
      ...DEFAULT_SITE_MOTIF,
      mode: "manual" as const,
      motif: "mid-autumn" as const,
      expiresAt: "2026-05-01",
    };
    expect(resolveActiveMotif(pinned, new Date("2026-04-30T16:00:00Z"))).toBe("mid-autumn");
    expect(resolveActiveMotif(pinned, new Date("2026-05-01T15:59:59Z"))).toBe("mid-autumn");
    expect(resolveActiveMotif(pinned, new Date("2026-05-01T16:00:00Z"))).toBeNull();

    expect(resolveActiveMotif({ ...pinned, expiresAt: "" }, new Date("2030-01-01T00:00:00Z"))).toBe(
      "mid-autumn",
    );
  });

  it("builds theme-aware CSS variables for each motif and computes next UTC+8 rollover delay", () => {
    expect(buildMotifCssVars(null)).toEqual({});
    expect(buildMotifCssVars("christmas")).toEqual({ "--motif-primary": "var(--jade11)" });
    expect(buildMotifCssVars("spring-festival")).toEqual({ "--motif-primary": "var(--red11)" });
    expect(buildMotifCssVars("dragon-boat")).toEqual({ "--motif-primary": "var(--jade11)" });
    expect(buildMotifCssVars("mid-autumn")).toEqual({ "--motif-primary": "var(--amber11)" });

    // 2026-12-26T15:59:00Z is 23:59:00 UTC+8 -> 60s + 1s buffer until next day
    expect(msUntilNextMotifDay(new Date("2026-12-26T15:59:00Z"))).toBe(61_000);
    // Exact UTC+8 midnight -> full day + 1s buffer
    expect(msUntilNextMotifDay(new Date("2026-12-26T16:00:00Z"))).toBe(86_401_000);
  });
});
