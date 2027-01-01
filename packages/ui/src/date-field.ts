import {
  type CalendarDate,
  type CalendarDateTime,
  type DateValue,
  parseDate,
  parseDateTime,
  Time,
  toCalendarDate,
  toCalendarDateTime,
} from "@internationalized/date";
import { defineComponent, watch } from "vue";

const LOCAL_DATE_TIME_RE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::\d{2})?$/;
const DATE_PREFIX_RE = /^(\d{4}-\d{2}-\d{2})/;

export function parseLocalDateString(raw: string | null | undefined): CalendarDate | undefined {
  if (!raw) return undefined;
  try {
    return parseDate(raw.trim());
  } catch {
    return undefined;
  }
}

export function formatLocalDateString(date: DateValue | null | undefined): string {
  return date ? toCalendarDate(date).toString() : "";
}

export function parseLocalDateTimeString(
  raw: string | null | undefined,
): CalendarDateTime | undefined {
  const minutes = raw && LOCAL_DATE_TIME_RE.exec(raw.trim())?.[1];
  if (!minutes) return undefined;
  try {
    return parseDateTime(minutes);
  } catch {
    return undefined;
  }
}

export function formatLocalDateTimeString(date: DateValue | null | undefined): string {
  return date ? toCalendarDateTime(date).toString().slice(0, 16) : "";
}

export function parseBoundaryDateTime(
  raw: string | null | undefined,
  endOfDay = false,
): CalendarDateTime | undefined {
  const exact = parseLocalDateTimeString(raw);
  if (exact) return exact;
  const day = parseLocalDateString(extractDateOnlyPrefix(raw));
  return day && toCalendarDateTime(day, endOfDay ? new Time(23, 59) : undefined);
}

export function extractDateOnlyPrefix(raw: string | null | undefined): string | undefined {
  return raw ? DATE_PREFIX_RE.exec(raw.trim())?.[1] : undefined;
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
