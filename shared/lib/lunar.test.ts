import { describe, expect, it } from "vitest";
import { LUNAR_MAX_YEAR, LUNAR_MIN_YEAR, lunarToUtcDayNumber, toUtcDayNumber } from "./lunar";

function dayToIso(dayNum: number | null): string | null {
  if (dayNum === null) return null;
  return new Date(dayNum * 86_400_000).toISOString().slice(0, 10);
}

describe("Chinese lunar calendar bit-packed converter (1901–2099)", () => {
  it("matches official GB/T 33661-2017 / HKO dates including 2027, 2030, 2033, 2040, and 2057", () => {
    expect(LUNAR_MIN_YEAR).toBe(1901);
    expect(LUNAR_MAX_YEAR).toBe(2099);

    // 2025–2036 key lunar festivals (including 2027 & 2030 where ICU drifts by 1 day)
    expect(dayToIso(lunarToUtcDayNumber(2025, 1, 1))).toBe("2025-01-29");
    expect(dayToIso(lunarToUtcDayNumber(2025, 5, 5))).toBe("2025-05-31");
    expect(dayToIso(lunarToUtcDayNumber(2025, 8, 15))).toBe("2025-10-06");
    expect(dayToIso(lunarToUtcDayNumber(2026, 1, 1))).toBe("2026-02-17");
    expect(dayToIso(lunarToUtcDayNumber(2026, 5, 5))).toBe("2026-06-19");
    expect(dayToIso(lunarToUtcDayNumber(2026, 8, 15))).toBe("2026-09-25");
    expect(dayToIso(lunarToUtcDayNumber(2027, 1, 1))).toBe("2027-02-06");
    expect(dayToIso(lunarToUtcDayNumber(2030, 1, 1))).toBe("2030-02-03");
    expect(dayToIso(lunarToUtcDayNumber(2033, 1, 1))).toBe("2033-01-31");
    expect(dayToIso(lunarToUtcDayNumber(2040, 1, 1))).toBe("2040-02-12");
    expect(dayToIso(lunarToUtcDayNumber(2040, 5, 5))).toBe("2040-06-14");
    expect(dayToIso(lunarToUtcDayNumber(2040, 8, 15))).toBe("2040-09-20");

    // Famous GB/T 33661-2017 / HKO verification dates (2033 leap 11th month, 2057/2089/2097)
    expect(dayToIso(lunarToUtcDayNumber(2033, 11, 1, true))).toBe("2033-12-22");
    expect(dayToIso(lunarToUtcDayNumber(2057, 9, 1))).toBe("2057-09-28");
    expect(dayToIso(lunarToUtcDayNumber(2089, 9, 1))).toBe("2089-10-04");
    expect(dayToIso(lunarToUtcDayNumber(2097, 9, 1))).toBe("2097-10-05");
  });

  it("distinguishes leap months from regular months and rejects invalid dates cleanly", () => {
    // 2028 has leap 5th month: regular 5/5 is 2028-05-28; leap 5/5 is 2028-06-27
    expect(dayToIso(lunarToUtcDayNumber(2028, 5, 5, false))).toBe("2028-05-28");
    expect(dayToIso(lunarToUtcDayNumber(2028, 5, 5, true))).toBe("2028-06-27");

    // 2026 has no leap month; 2025 12th month has 29 days (no day 30)
    expect(lunarToUtcDayNumber(2026, 5, 5, true)).toBeNull();
    expect(lunarToUtcDayNumber(2025, 12, 29)).toBe(toUtcDayNumber(2026, 2, 16));
    expect(lunarToUtcDayNumber(2025, 12, 30)).toBeNull();

    // Out-of-range years and invalid inputs return null
    expect(lunarToUtcDayNumber(1900, 1, 1)).toBeNull();
    expect(lunarToUtcDayNumber(2100, 1, 1)).toBeNull();
    expect(lunarToUtcDayNumber(2026, 0, 1)).toBeNull();
    expect(lunarToUtcDayNumber(2026, 13, 1)).toBeNull();
    expect(lunarToUtcDayNumber(2026, 1, 0)).toBeNull();
  });
});
