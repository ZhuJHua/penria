import { describe, expect, it } from "vitest";
import { t as adminT } from "./admin";
import enAdmin from "./en.admin.json";
import enPublic from "./en.json";
import {
  formatArchiveMonth,
  formatIsoDate,
  formatRelativeActivity,
  formatRunningDays,
  parseLocale,
  tf,
} from "./index";
import zhCNAdmin from "./zh-CN.admin.json";
import zhCNPublic from "./zh-CN.json";

const zhCN = { ...zhCNPublic, ...zhCNAdmin };
const en = { ...enPublic, ...enAdmin };

function extractPlaceholders(value: string): string[] {
  return [...value.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]!).sort();
}

describe("i18n catalogs", () => {
  it("keeps exact key parity between zh-CN and en", () => {
    const zhKeys = Object.keys(zhCN).sort();
    const enKeys = Object.keys(en).sort();
    expect(enKeys).toEqual(zhKeys);
    expect(Object.keys(enPublic).sort()).toEqual(Object.keys(zhCNPublic).sort());
    // Overlapping keys would let the admin catalog silently shadow public copy.
    expect(Object.keys(zhCNPublic).filter((key) => key in zhCNAdmin)).toEqual([]);
  });

  it("ensures all values are non-empty and share identical placeholders", () => {
    for (const [key, zhValue] of Object.entries(zhCN)) {
      const enValue = en[key as keyof typeof en];
      expect(zhValue.trim().length, `zh-CN.${key} is empty`).toBeGreaterThan(0);
      expect(enValue.trim().length, `en.${key} is empty`).toBeGreaterThan(0);
      expect(extractPlaceholders(enValue), `placeholder mismatch for ${key}`).toEqual(
        extractPlaceholders(zhValue),
      );
    }
  });

  it("interpolates placeholders and parses locales cleanly", () => {
    expect(parseLocale("en")).toBe("en");
    expect(parseLocale("zh-CN")).toBe("zh-CN");
    expect(parseLocale("zh")).toBe("zh-CN");
    expect(parseLocale("fr", "en")).toBe("en");
    expect(adminT("zh-CN", "editorialDesk")).toBe("管理后台");
    expect(adminT("en", "editorialDesk")).toBe("Admin");
    expect(tf("en", "readingMinutes", { minutes: 6 })).toBe("6 min read");
    expect(formatIsoDate("2026-11-28T12:00:00.000Z")).toBe("2026-11-28");
    expect(formatArchiveMonth("2026", "11", "zh-CN")).toBe("11 月");
    expect(formatArchiveMonth("2026", "11", "en")).toBe("November");
  });

  it("counts running days at UTC midnight regardless of the rendering time zone", () => {
    expect(formatRunningDays("2026-12-14", "en", new Date("2026-12-14T23:59:59Z"))).toBe("0d");
    expect(formatRunningDays("2026-12-14", "en", new Date("2026-12-15T00:00:00Z"))).toBe("1d");
  });

  it("formats site running days and relative activity across zh-CN and en", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    expect(formatRunningDays("2023-01-20", "zh-CN", now)).toBe("3 年 329 天");
    expect(formatRunningDays("2023-01-20", "en", now)).toBe("3y 329d");
    expect(formatRunningDays("2026-12-01", "zh-CN", now)).toBe("13 天");
    expect(formatRunningDays("2026-12-01", "en", now)).toBe("13d");
    expect(formatRunningDays("2025-12-14", "zh-CN", now)).toBe("1 年");
    expect(formatRunningDays("2025-12-14", "en", now)).toBe("1y");
    expect(formatRunningDays("", "zh-CN", now)).toBeNull();
    expect(formatRunningDays("2027-01-01", "zh-CN", now)).toBeNull();
    expect(formatRunningDays("2024-02-30", "zh-CN", now)).toBeNull();

    expect(formatRelativeActivity("2026-12-14T11:45:00Z", "zh-CN", now)).toBe("刚刚");
    expect(formatRelativeActivity("2026-12-14T11:45:00Z", "en", now)).toBe("Just now");
    expect(formatRelativeActivity("2026-12-14T08:00:00Z", "zh-CN", now)).toBe("4 小时前");
    expect(formatRelativeActivity("2026-12-14T08:00:00Z", "en", now)).toBe("4h ago");
    expect(formatRelativeActivity("2026-12-10T12:00:00Z", "zh-CN", now)).toBe("4 天前");
    expect(formatRelativeActivity("2026-10-10T12:00:00Z", "zh-CN", now)).toBe("2 个月前");
    expect(formatRelativeActivity("2026-10-10T12:00:00Z", "en", now)).toBe("2mo ago");
    expect(formatRelativeActivity("2024-12-01T12:00:00Z", "zh-CN", now)).toBe("2 年前");
    expect(formatRelativeActivity(null, "zh-CN", now)).toBeNull();
  });
});
