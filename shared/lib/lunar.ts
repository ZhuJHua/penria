// Bit-packed 1901–2099 Chinese lunar calendar table (HKO / GB/T 33661-2017; MIT encoding from OPN48/cnLunar).
// Each 17-bit integer encodes one lunar year:
//   bits 0..11  -> months 1..12 length (0 = 29 days, 1 = 30 days)
//   bit 12      -> leap month length (0 = 29 days, 1 = 30 days)
//   bits 13..16 -> leap month number (1..12, or 0 if no leap month)
const LUNAR_MONTH_DATA: readonly number[] = [
  0x00752, 0x00ea5, 0x0ab2a, 0x0064b, 0x00a9b, 0x09aa6, 0x0056a, 0x00b59, 0x04baa, 0x00752, 0x0cda5,
  0x00b25, 0x00a4b, 0x0ba4b, 0x002ad, 0x0056b, 0x045b5, 0x00da9, 0x0fe92, 0x00e92, 0x00d25, 0x0ad2d,
  0x00a56, 0x002b6, 0x09ad5, 0x006d4, 0x00ea9, 0x04f4a, 0x00e92, 0x0c6a6, 0x0052b, 0x00a57, 0x0b956,
  0x00b5a, 0x006d4, 0x07761, 0x00749, 0x0fb13, 0x00a93, 0x0052b, 0x0d51b, 0x00aad, 0x0056a, 0x09da5,
  0x00ba4, 0x00b49, 0x04d4b, 0x00a95, 0x0eaad, 0x00536, 0x00aad, 0x0baca, 0x005b2, 0x00da5, 0x07ea2,
  0x00d4a, 0x10595, 0x00a97, 0x00556, 0x0c575, 0x00ad5, 0x006d2, 0x08755, 0x00ea5, 0x0064a, 0x0664f,
  0x00a9b, 0x0eada, 0x0056a, 0x00b69, 0x0abb2, 0x00b52, 0x00b25, 0x08b2b, 0x00a4b, 0x10aab, 0x002ad,
  0x0056d, 0x0d5a9, 0x00da9, 0x00d92, 0x08e95, 0x00d25, 0x14e4d, 0x00a56, 0x002b6, 0x0c2f5, 0x006d5,
  0x00ea9, 0x0af52, 0x00e92, 0x00d26, 0x0652e, 0x00a57, 0x10ad6, 0x0035a, 0x006d5, 0x0ab69, 0x00749,
  0x00693, 0x08a9b, 0x0052b, 0x00a5b, 0x04aae, 0x0056a, 0x0edd5, 0x00ba4, 0x00b49, 0x0ad53, 0x00a95,
  0x0052d, 0x0855d, 0x00ab5, 0x12baa, 0x005d2, 0x00da5, 0x0de8a, 0x00d4a, 0x00c95, 0x08a9e, 0x00556,
  0x00ab5, 0x04ada, 0x006d2, 0x0c765, 0x00725, 0x0064b, 0x0a657, 0x00cab, 0x0055a, 0x0656e, 0x00b69,
  0x16f52, 0x00b52, 0x00b25, 0x0dd0b, 0x00a4b, 0x004ab, 0x0a2bb, 0x005ad, 0x00b6a, 0x04daa, 0x00d92,
  0x0eea5, 0x00d25, 0x00a55, 0x0ba4d, 0x004b6, 0x005b5, 0x076d2, 0x00ec9, 0x10f92, 0x00e92, 0x00d26,
  0x0d516, 0x00a57, 0x00556, 0x09365, 0x00755, 0x00749, 0x0674b, 0x00693, 0x0eaab, 0x0052b, 0x00a5b,
  0x0aaba, 0x0056a, 0x00b65, 0x08baa, 0x00b4a, 0x10d95, 0x00a95, 0x0052d, 0x0c56d, 0x00ab5, 0x005aa,
  0x085d5, 0x00da5, 0x00d4a, 0x06e4d, 0x00c96, 0x0ecce, 0x00556, 0x00ab5, 0x0bad2, 0x006d2, 0x00ea5,
  0x0872a, 0x0068b, 0x10697, 0x004ab, 0x0055b, 0x0d556, 0x00b6a, 0x00752, 0x08b95, 0x00b45, 0x00a8b,
  0x04a4f,
];

export const LUNAR_MIN_YEAR = 1901;
export const LUNAR_MAX_YEAR = LUNAR_MIN_YEAR + LUNAR_MONTH_DATA.length - 1;

const DAY_MS = 86_400_000;
const BASE_NEW_YEAR_DAY = Math.floor(Date.UTC(1901, 1, 19) / DAY_MS);

function getLunarYearDays(code: number): number {
  let days = 0;
  for (let m = 0; m < 12; m++) {
    days += code & (1 << m) ? 30 : 29;
  }
  if ((code >> 13) & 0xf) {
    days += code & (1 << 12) ? 30 : 29;
  }
  return days;
}

const LUNAR_YEAR_START_DAYS = (() => {
  const starts = new Int32Array(LUNAR_MONTH_DATA.length);
  let cursor = BASE_NEW_YEAR_DAY;
  for (let i = 0; i < LUNAR_MONTH_DATA.length; i++) {
    starts[i] = cursor;
    cursor += getLunarYearDays(LUNAR_MONTH_DATA[i]!);
  }
  return starts;
})();

export function toUtcDayNumber(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

/** Resolves a Chinese lunar date (1901–2099) to a UTC day number, or null if out of range / invalid. */
export function lunarToUtcDayNumber(
  lunarYear: number,
  month: number,
  day: number,
  isLeap = false,
): number | null {
  if (lunarYear < LUNAR_MIN_YEAR || lunarYear > LUNAR_MAX_YEAR) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(day) || day < 1) return null;

  const idx = lunarYear - LUNAR_MIN_YEAR;
  const code = LUNAR_MONTH_DATA[idx]!;
  const leapMonth = (code >> 13) & 0xf;
  const leapDays = code & (1 << 12) ? 30 : 29;
  if (isLeap && leapMonth !== month) return null;

  const targetMonthDays = isLeap ? leapDays : code & (1 << (month - 1)) ? 30 : 29;
  if (day > targetMonthDays) return null;

  let offset = 0;
  for (let m = 1; m < month; m++) {
    offset += code & (1 << (m - 1)) ? 30 : 29;
    if (m === leapMonth) offset += leapDays;
  }
  if (isLeap) {
    offset += code & (1 << (month - 1)) ? 30 : 29;
  }
  return LUNAR_YEAR_START_DAYS[idx]! + offset + (day - 1);
}
