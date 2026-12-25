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

  it("supports solar windows including cross-year ranges", () => {
    const crossYear = { kind: "solar" as const, startMonthDay: "12-30", endMonthDay: "01-02" };
    expect(matchesMotifSchedule(crossYear, 2026, "12-29")).toBe(false);
    expect(matchesMotifSchedule(crossYear, 2026, "12-30")).toBe(true);
    expect(matchesMotifSchedule(crossYear, 2026, "12-31")).toBe(true);
    expect(matchesMotifSchedule(crossYear, 2027, "01-01")).toBe(true);
    expect(matchesMotifSchedule(crossYear, 2027, "01-02")).toBe(true);
    expect(matchesMotifSchedule(crossYear, 2027, "01-03")).toBe(false);
  });

  it("resolves auto calendar windows accurately across solar and lunar holidays in UTC+8", () => {
    // Christmas: Dec 24-26 in UTC+8
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-12-23T15:59:59Z"))).toBeNull();
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-12-23T16:00:00Z"))).toBe(
      "christmas",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-12-26T15:59:59Z"))).toBe(
      "christmas",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-12-26T16:00:00Z"))).toBeNull();

    // Spring Festival 2026: Feb 16 - Feb 21
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-02-15T12:00:00Z"))).toBeNull();
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-02-16T04:00:00Z"))).toBe(
      "spring-festival",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-02-21T04:00:00Z"))).toBe(
      "spring-festival",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-02-22T04:00:00Z"))).toBeNull();

    // Dragon Boat 2026: Jun 18 - Jun 20
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-06-17T12:00:00Z"))).toBeNull();
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-06-19T04:00:00Z"))).toBe(
      "dragon-boat",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-06-21T04:00:00Z"))).toBeNull();

    // Mid-Autumn 2026: Sep 24 - Sep 26
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-09-23T12:00:00Z"))).toBeNull();
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-09-25T04:00:00Z"))).toBe(
      "mid-autumn",
    );
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2026-09-27T04:00:00Z"))).toBeNull();

    // Year outside lunar table (2040) still matches solar Christmas, returns null for lunar dates
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2040-02-12T04:00:00Z"))).toBeNull();
    expect(resolveActiveMotif(DEFAULT_SITE_MOTIF, new Date("2040-12-25T04:00:00Z"))).toBe(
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
