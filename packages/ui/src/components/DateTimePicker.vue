<script lang="ts">
import { tv } from "../tv";

const dateTimePickerStyles = tv({
  slots: {
    timeRow: "mt-2.5 pt-2.5 border-t border-hairline flex items-center justify-between gap-2",
    timeLabel: "text-caption text-metadata font-ui-medium",
    timeField: "inline-flex items-center gap-0.5 text-control tabular-nums",
    timeColon: "text-metadata select-none",
  },
});
</script>

<script setup lang="ts">
import {
  CalendarDateTime,
  type DateValue,
  getLocalTimeZone,
  parseDate,
  Time,
  today,
} from "@internationalized/date";
import { TimeFieldInput, TimeFieldRoot, type TimeValue } from "reka-ui";
import { computed, ref, useId } from "vue";
import { useUiLabel } from "../config";
import {
  extractDateOnlyPrefix,
  formatLocalDateString,
  formatLocalDateTimeString,
  parseBoundaryDateTime,
  parseLocalDateTimeString,
} from "../date-field";
import type { DateControlHandle, DatePickerProps } from "../field";
import { controlStyles } from "../tv";
import Calendar from "./Calendar.vue";
import DateFieldShell from "./DateFieldShell.vue";

const props = withDefaults(defineProps<DatePickerProps>(), {
  clearable: true,
  invalid: undefined,
  size: "default",
});

const emit = defineEmits<{
  "update:modelValue": [value: string];
  incompleteChange: [incomplete: boolean];
}>();

const styles = dateTimePickerStyles();
const segmentClass = controlStyles().dateSegment({ class: "px-1" });

const open = ref(false);
const shellRef = ref<InstanceType<typeof DateFieldShell> | null>(null);

const parsedModel = computed<CalendarDateTime | undefined>(() =>
  parseLocalDateTimeString(props.modelValue),
);
const parsedMin = computed<CalendarDateTime | undefined>(() => parseBoundaryDateTime(props.min));
const parsedMax = computed<CalendarDateTime | undefined>(() =>
  parseBoundaryDateTime(props.max, true),
);

const datePart = computed(() => formatLocalDateString(parsedModel.value));

const MIDNIGHT = new Time();
const timeFieldKey = ref(0);
const timeLabelId = useId();
const timeLabel = useUiLabel("time");

function clampDateTime(dt: CalendarDateTime): CalendarDateTime {
  if (parsedMin.value && dt.compare(parsedMin.value) < 0) return parsedMin.value;
  if (parsedMax.value && dt.compare(parsedMax.value) > 0) return parsedMax.value;
  return dt;
}

function handleFieldUpdate(value: DateValue | undefined) {
  emit("update:modelValue", formatLocalDateTimeString(value));
}

function handleCalendarSelect(dateStr: string) {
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
  shellRef.value?.setIncomplete(false);
  emit("update:modelValue", formatLocalDateTimeString(next));
}

function handleTimeUpdate(time: TimeValue | undefined) {
  if (!time) return;
  const base = parsedModel.value ?? today(getLocalTimeZone());
  const next = new CalendarDateTime(base.year, base.month, base.day, time.hour, time.minute);
  shellRef.value?.setIncomplete(false);
  emit("update:modelValue", formatLocalDateTimeString(next));
}

/** Bounds wait until the field is left, since "1" on the way to "17" may be out of range. */
function handleTimeFocusOut(event: FocusEvent) {
  if ((event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) return;
  // Remounting drops a half-deleted time, which never reached the model.
  timeFieldKey.value += 1;
  const current = parsedModel.value;
  if (!current) return;
  const next = clampDateTime(current);
  if (next.compare(current) !== 0) emit("update:modelValue", formatLocalDateTimeString(next));
}

defineExpose<DateControlHandle>({
  focus: () => shellRef.value?.focus(),
  reset: () => shellRef.value?.reset(),
});
</script>

<template>
  <DateFieldShell
    ref="shellRef"
    v-model:open="open"
    :model-value="parsedModel"
    :has-value="Boolean(props.modelValue)"
    :min-value="parsedMin"
    :max-value="parsedMax"
    granularity="minute"
    :hour-cycle="24"
    :id="props.id"
    :name="props.name"
    :disabled="props.disabled"
    :readonly="props.readonly"
    :required="props.required"
    :invalid="props.invalid"
    :clearable="props.clearable"
    :size="props.size"
    :class="props.class"
    @update:model-value="handleFieldUpdate"
    @incomplete-change="emit('incompleteChange', $event)"
    @clear="emit('update:modelValue', '')"
  >
    <template #popover="{ disabled }">
      <Calendar
        :model-value="datePart"
        :min="extractDateOnlyPrefix(props.min)"
        :max="extractDateOnlyPrefix(props.max)"
        :disabled="disabled"
        @update:model-value="handleCalendarSelect"
      />
      <div :class="styles.timeRow()">
        <span :id="timeLabelId" :class="styles.timeLabel()">
          {{ timeLabel }}
        </span>
        <TimeFieldRoot
          v-slot="{ segments }"
          :key="timeFieldKey"
          :model-value="parsedModel ?? MIDNIGHT"
          :hour-cycle="24"
          :disabled="disabled"
          :aria-labelledby="timeLabelId"
          :class="styles.timeField()"
          @update:model-value="handleTimeUpdate"
          @focusout="handleTimeFocusOut"
        >
          <TimeFieldInput
            v-for="(item, index) in segments"
            :key="`${item.part}-${index}`"
            :part="item.part"
            :data-time-segment="item.part"
            :class="item.part === 'literal' ? styles.timeColon() : segmentClass"
          >
            {{ item.value }}
          </TimeFieldInput>
        </TimeFieldRoot>
      </div>
    </template>
  </DateFieldShell>
</template>
