<script lang="ts">
import { tv } from "./tv";

export {
  formatLocalDateTimeString,
  parseLocalDateTimeString,
} from "./date-field-shared";

const dateTimePickerStyles = tv({
  slots: {
    timeRow: "mt-2.5 pt-2.5 border-t border-hairline flex items-center justify-between gap-2",
    timeLabel: "text-[12px] text-metadata font-ui-medium",
    timeInputs: "inline-flex items-center gap-1 tabular-nums",
    timeInput:
      "w-10 h-8 px-1.5 text-center border border-control-edge rounded-control bg-paper text-ink text-meta tabular-nums focus:border-ink",
    timeColon: "text-metadata",
  },
});
</script>

<script setup lang="ts">
import {
  CalendarDateTime,
  type DateValue,
  getLocalTimeZone,
  parseDate,
  today,
} from "@internationalized/date";
import { storeToRefs } from "pinia";
import { computed, nextTick, ref, watch } from "vue";
import { useSiteStore } from "~/stores/site";
import Calendar from "./Calendar.vue";
import DateFieldShell from "./DateFieldShell.vue";
import {
  extractDateOnlyPrefix,
  formatLocalDateString,
  formatLocalDateTimeString,
  parseBoundaryDateTime,
  parseLocalDateTimeString,
} from "./date-field-shared";
import type { UiClassValue } from "./field-utils";

const props = withDefaults(
  defineProps<{
    modelValue: string;
    id?: string;
    name?: string;
    min?: string;
    max?: string;
    locale?: string;
    disabled?: boolean;
    readonly?: boolean;
    required?: boolean;
    invalid?: boolean;
    describedBy?: string;
    clearable?: boolean;
    clearLabel?: string;
    openCalendarLabel?: string;
    timeLabel?: string;
    hourLabel?: string;
    minuteLabel?: string;
    prevMonthLabel?: string;
    nextMonthLabel?: string;
    size?: "default" | "compact";
    class?: UiClassValue;
  }>(),
  {
    clearable: true,
    invalid: undefined,
    size: "default",
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: string];
  incompleteChange: [incomplete: boolean];
}>();

const styles = dateTimePickerStyles();
const { locale: siteLocale } = storeToRefs(useSiteStore());
const resolvedLocale = computed(() => props.locale ?? siteLocale.value);

const open = ref(false);
const shellRef = ref<InstanceType<typeof DateFieldShell> | null>(null);
const hourInputRef = ref<HTMLInputElement | null>(null);
const minuteInputRef = ref<HTMLInputElement | null>(null);
const hourDraft = ref<string | null>(null);
const minuteDraft = ref<string | null>(null);

const parsedModel = computed<CalendarDateTime | undefined>(() =>
  parseLocalDateTimeString(props.modelValue),
);
const parsedMin = computed<CalendarDateTime | undefined>(() => parseBoundaryDateTime(props.min));
const parsedMax = computed<CalendarDateTime | undefined>(() =>
  parseBoundaryDateTime(props.max, true),
);

const datePart = computed<string | null>(() => {
  const dt = parsedModel.value;
  return dt ? formatLocalDateString(dt) : null;
});

const hourStr = computed(() => String(parsedModel.value?.hour ?? 0).padStart(2, "0"));
const minuteStr = computed(() => String(parsedModel.value?.minute ?? 0).padStart(2, "0"));

function clampDateTime(dt: CalendarDateTime): CalendarDateTime {
  if (parsedMin.value && dt.compare(parsedMin.value) < 0) return parsedMin.value;
  if (parsedMax.value && dt.compare(parsedMax.value) > 0) return parsedMax.value;
  return dt;
}

watch(open, (isOpen) => {
  if (!isOpen) {
    hourDraft.value = null;
    minuteDraft.value = null;
  }
});

function handleFieldUpdate(value: DateValue | undefined) {
  emit("update:modelValue", formatLocalDateTimeString(value));
}

function handleCalendarSelect(dateStr: string) {
  if (!dateStr) return;
  const parsed = parseDate(dateStr);
  const current = parsedModel.value;
  const next = clampDateTime(
    new CalendarDateTime(
      parsed.year,
      parsed.month,
      parsed.day,
      current?.hour ?? 0,
      current?.minute ?? 0,
    ),
  );
  hourDraft.value = null;
  minuteDraft.value = null;
  shellRef.value?.setIncomplete(false);
  emit("update:modelValue", formatLocalDateTimeString(next));
}

function resolveTimeEdit(kind: "hour" | "minute", rawValue: string): CalendarDateTime | undefined {
  if (props.disabled || props.readonly) return undefined;
  const trimmed = rawValue.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const num = Number.parseInt(trimmed, 10);
  const clamped = kind === "hour" ? Math.min(23, Math.max(0, num)) : Math.min(59, Math.max(0, num));
  const base =
    parsedModel.value ??
    (() => {
      const d = today(getLocalTimeZone());
      return new CalendarDateTime(d.year, d.month, d.day, 0, 0);
    })();
  return clampDateTime(
    new CalendarDateTime(
      base.year,
      base.month,
      base.day,
      kind === "hour" ? clamped : base.hour,
      kind === "minute" ? clamped : base.minute,
    ),
  );
}

function applyTimeEdit(kind: "hour" | "minute", rawValue: string): CalendarDateTime | undefined {
  const next = resolveTimeEdit(kind, rawValue);
  if (!next) return undefined;
  const formatted = formatLocalDateTimeString(next);
  shellRef.value?.setIncomplete(false);
  if (formatted !== props.modelValue) {
    emit("update:modelValue", formatted);
  }
  return next;
}

function handleTimeInput(kind: "hour" | "minute", event: Event) {
  const target = event.target as HTMLInputElement | null;
  if (!target) return;
  if (kind === "hour") {
    hourDraft.value = target.value;
  } else {
    minuteDraft.value = target.value;
  }
  applyTimeEdit(kind, target.value);
}

function syncTimeInputValue(
  kind: "hour" | "minute",
  target: HTMLInputElement | null,
  resolved?: CalendarDateTime,
) {
  const fallback = kind === "hour" ? hourStr.value : minuteStr.value;
  const normalized = resolved
    ? String(kind === "hour" ? resolved.hour : resolved.minute).padStart(2, "0")
    : fallback;
  if (target) {
    target.value = normalized;
  }
  const inputEl = kind === "hour" ? hourInputRef.value : minuteInputRef.value;
  if (inputEl && inputEl !== target) {
    inputEl.value = normalized;
  }
}

async function handleTimeCommit(kind: "hour" | "minute", event: Event) {
  const target = event.target as HTMLInputElement | null;
  const resolved = applyTimeEdit(kind, target?.value ?? "");
  if (kind === "hour") {
    hourDraft.value = null;
  } else {
    minuteDraft.value = null;
  }
  syncTimeInputValue(kind, target, resolved);
  await nextTick();
  if ((kind === "hour" ? hourDraft.value : minuteDraft.value) === null) {
    syncTimeInputValue(kind, target);
  }
}

function handleClear() {
  hourDraft.value = null;
  minuteDraft.value = null;
  emit("update:modelValue", "");
}
</script>

<template>
  <DateFieldShell
    ref="shellRef"
    v-model:open="open"
    :model-value="parsedModel"
    :has-value="Boolean(props.modelValue)"
    :min-value="parsedMin"
    :max-value="parsedMax"
    :locale="resolvedLocale"
    granularity="minute"
    :hour-cycle="24"
    :id="props.id"
    :name="props.name"
    :disabled="props.disabled"
    :readonly="props.readonly"
    :required="props.required"
    :invalid="props.invalid"
    :described-by="props.describedBy"
    :clearable="props.clearable"
    :clear-label="props.clearLabel"
    :open-calendar-label="props.openCalendarLabel"
    :size="props.size"
    :class="props.class"
    @update:model-value="handleFieldUpdate"
    @incomplete-change="emit('incompleteChange', $event)"
    @clear="handleClear"
  >
    <template #popover>
      <Calendar
        :model-value="datePart"
        :min="extractDateOnlyPrefix(props.min)"
        :max="extractDateOnlyPrefix(props.max)"
        :locale="resolvedLocale"
        :disabled="props.disabled"
        :readonly="props.readonly"
        :prev-month-label="props.prevMonthLabel"
        :next-month-label="props.nextMonthLabel"
        @update:model-value="handleCalendarSelect"
      />
      <div :class="styles.timeRow()">
        <span :class="styles.timeLabel()">
          {{ props.timeLabel ?? "24h" }}
        </span>
        <div :class="styles.timeInputs()">
          <input
            ref="hourInputRef"
            type="text"
            inputmode="numeric"
            maxlength="2"
            data-control-inner=""
            :value="hourDraft ?? hourStr"
            :disabled="props.disabled || props.readonly"
            :aria-label="props.hourLabel ?? 'Hour'"
            :class="styles.timeInput()"
            @input="handleTimeInput('hour', $event)"
            @change="handleTimeCommit('hour', $event)"
            @blur="handleTimeCommit('hour', $event)"
          >
          <span :class="styles.timeColon()" aria-hidden="true">:</span>
          <input
            ref="minuteInputRef"
            type="text"
            inputmode="numeric"
            maxlength="2"
            data-control-inner=""
            :value="minuteDraft ?? minuteStr"
            :disabled="props.disabled || props.readonly"
            :aria-label="props.minuteLabel ?? 'Minute'"
            :class="styles.timeInput()"
            @input="handleTimeInput('minute', $event)"
            @change="handleTimeCommit('minute', $event)"
            @blur="handleTimeCommit('minute', $event)"
          >
        </div>
      </div>
    </template>
  </DateFieldShell>
</template>
