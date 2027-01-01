import {
  type CalendarDate,
  CalendarDateTime,
  type DateValue,
  parseDate,
  parseDateTime,
} from "@internationalized/date";
import { defineComponent, watch } from "vue";

const LOCAL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATE_TIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const DATE_PREFIX_RE = /^(\d{4}-\d{2}-\d{2})/;

export function parseLocalDateString(raw: string | null | undefined): CalendarDate | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!LOCAL_DATE_RE.test(trimmed)) return undefined;
  try {
    return parseDate(trimmed);
  } catch {
    return undefined;
  }
}

export function formatLocalDateString(date: DateValue | null | undefined): string {
  if (!date) return "";
  const year = String(date.year).padStart(4, "0");
  const month = String(date.month).padStart(2, "0");
  const day = String(date.day).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function parseLocalDateTimeString(
  raw: string | null | undefined,
): CalendarDateTime | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const match = LOCAL_DATE_TIME_RE.exec(trimmed);
  if (!match) return undefined;
  try {
    const parsed = parseDateTime(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}`);
    return new CalendarDateTime(parsed.year, parsed.month, parsed.day, parsed.hour, parsed.minute);
  } catch {
    return undefined;
  }
}

export function formatLocalDateTimeString(date: DateValue | null | undefined): string {
  if (!date) return "";
  const year = String(date.year).padStart(4, "0");
  const month = String(date.month).padStart(2, "0");
  const day = String(date.day).padStart(2, "0");
  const hour = "hour" in date ? String(date.hour).padStart(2, "0") : "00";
  const minute = "minute" in date ? String(date.minute).padStart(2, "0") : "00";
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

export function parseBoundaryDateTime(
  raw: string | null | undefined,
  endOfDay = false,
): CalendarDateTime | undefined {
  if (!raw) return undefined;
  const dt = parseLocalDateTimeString(raw);
  if (dt) return dt;
  const prefix = DATE_PREFIX_RE.exec(raw.trim());
  if (!prefix?.[1]) return undefined;
  try {
    const d = parseDate(prefix[1]);
    return new CalendarDateTime(d.year, d.month, d.day, endOfDay ? 23 : 0, endOfDay ? 59 : 0);
  } catch {
    return undefined;
  }
}

export function extractDateOnlyPrefix(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  return DATE_PREFIX_RE.exec(raw.trim())?.[1];
}

export function isDateSegmentsIncomplete(
  segments: readonly { part: string; value: string }[],
): boolean {
  const editable = segments.filter(
    (seg) => seg.part !== "literal" && seg.part !== "timeZoneName" && seg.part !== "dayPeriod",
  );
  if (editable.length === 0) return false;
  const filled = editable.filter((seg) => /^\d+$/.test(seg.value)).length;
  return filled > 0 && filled < editable.length;
}

export const SegmentWatcher = defineComponent({
  name: "PenriaDateSegmentWatcher",
  props: {
    segments: {
      type: Array as () => readonly { part: string; value: string }[],
      required: true,
    },
    onIncompleteChange: {
      type: Function as unknown as () => (incomplete: boolean) => void,
      required: true,
    },
  },
  setup(props) {
    watch(
      () => isDateSegmentsIncomplete(props.segments),
      (next) => props.onIncompleteChange(next),
      { immediate: true },
    );
    return () => null;
  },
});
