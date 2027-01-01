<script lang="ts">
import { cn, controlStyles, tv } from "./tv";

export {
  formatLocalDateString as formatCalendarDateString,
  parseLocalDateString as parseCalendarDateString,
} from "./date-field-shared";

const calendarStyles = tv({
  slots: {
    root: "w-[264px] select-none font-sans text-ink tabular-nums",
    header: "flex items-center justify-between gap-1 pb-2.5",
    navButton: [controlStyles().action(), "size-8"],
    heading: "text-control leading-[1.4] font-ui-semibold text-ink tabular-nums",
    grid: "w-full border-collapse",
    headRow: "grid grid-cols-7 mb-1",
    headCell: "h-7 grid place-items-center text-[12px] font-ui-medium text-metadata",
    body: "grid gap-0.5",
    row: "grid grid-cols-7 gap-0.5",
    cell: "p-0 text-center",
    cellTrigger: [
      "inline-grid place-items-center size-9 w-full rounded-control text-meta leading-none text-ink tabular-nums",
      "transition-colors duration-160 ease-ink",
      "hover:not-data-[disabled]:not-data-[selected]:bg-inset",
      "data-[today]:underline data-[today]:underline-offset-4",
      "data-[selected]:bg-ink data-[selected]:text-paper data-[selected]:font-ui-semibold",
      "data-[outside-view]:text-metadata/45",
      "data-[disabled]:text-metadata/40 data-[disabled]:cursor-default",
      "data-[unavailable]:line-through",
    ],
  },
});
</script>

<script setup lang="ts">
import type { DateValue } from "@internationalized/date";
import { ChevronLeft, ChevronRight } from "@lucide/vue";
import { storeToRefs } from "pinia";
import {
  CalendarCell,
  CalendarCellTrigger,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHead,
  CalendarGridRow,
  CalendarHeadCell,
  CalendarHeader,
  CalendarHeading,
  CalendarNext,
  CalendarPrev,
  CalendarRoot,
} from "reka-ui";
import { computed } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import { formatLocalDateString, parseLocalDateString } from "./date-field-shared";
import type { UiClassValue } from "./field-utils";
import Icon from "./Icon.vue";

const props = withDefaults(
  defineProps<{
    modelValue?: string | null;
    min?: string;
    max?: string;
    locale?: string;
    disabled?: boolean;
    readonly?: boolean;
    weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
    fixedWeeks?: boolean;
    prevMonthLabel?: string;
    nextMonthLabel?: string;
    class?: UiClassValue;
  }>(),
  {
    modelValue: null,
    fixedWeeks: false,
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: string];
}>();

const styles = calendarStyles();
const { locale: siteLocale } = storeToRefs(useSiteStore());
const resolvedLocale = computed(() => props.locale ?? siteLocale.value);

const parsedModel = computed<DateValue | undefined>(() => parseLocalDateString(props.modelValue));
const parsedMin = computed<DateValue | undefined>(() => parseLocalDateString(props.min));
const parsedMax = computed<DateValue | undefined>(() => parseLocalDateString(props.max));

function handleUpdate(value: DateValue | undefined) {
  emit("update:modelValue", formatLocalDateString(value));
}
</script>

<template>
  <CalendarRoot
    v-slot="{ grid, weekDays }"
    :model-value="parsedModel"
    :min-value="parsedMin"
    :max-value="parsedMax"
    :locale="resolvedLocale"
    :disabled="props.disabled"
    :readonly="props.readonly"
    :week-starts-on="props.weekStartsOn"
    :fixed-weeks="props.fixedWeeks"
    :class="cn(styles.root(), props.class)"
    @update:model-value="handleUpdate"
  >
    <CalendarHeader :class="styles.header()">
      <CalendarPrev
        data-control-action=""
        :aria-label="props.prevMonthLabel ?? t(siteLocale, 'paginationPrev')"
        :class="styles.navButton()"
      >
        <Icon :icon="ChevronLeft" :size="15" />
      </CalendarPrev>
      <CalendarHeading :class="styles.heading()" />
      <CalendarNext
        data-control-action=""
        :aria-label="props.nextMonthLabel ?? t(siteLocale, 'paginationNext')"
        :class="styles.navButton()"
      >
        <Icon :icon="ChevronRight" :size="15" />
      </CalendarNext>
    </CalendarHeader>

    <CalendarGrid v-for="month in grid" :key="month.value.toString()" :class="styles.grid()">
      <CalendarGridHead>
        <CalendarGridRow :class="styles.headRow()">
          <CalendarHeadCell v-for="day in weekDays" :key="day" :class="styles.headCell()">
            {{ day }}
          </CalendarHeadCell>
        </CalendarGridRow>
      </CalendarGridHead>
      <CalendarGridBody :class="styles.body()">
        <CalendarGridRow
          v-for="(weekDates, rowIndex) in month.rows"
          :key="`week-${rowIndex}`"
          :class="styles.row()"
        >
          <CalendarCell
            v-for="weekDate in weekDates"
            :key="weekDate.toString()"
            :date="weekDate"
            :class="styles.cell()"
          >
            <CalendarCellTrigger
              :day="weekDate"
              :month="month.value"
              :class="styles.cellTrigger()"
            />
          </CalendarCell>
        </CalendarGridRow>
      </CalendarGridBody>
    </CalendarGrid>
  </CalendarRoot>
</template>
