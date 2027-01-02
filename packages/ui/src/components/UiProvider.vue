<script setup lang="ts">
import { setLucideProps } from "@lucide/vue";
import { ConfigProvider, createDateSegmentTranslations, TooltipProvider } from "reka-ui";
import { computed, useId } from "vue";
import { DEFAULT_UI_LABELS, provideUiConfig, type UiLabels } from "../config";
import { ICON_STROKE_WIDTH } from "../field";

const props = defineProps<{
  locale: string;
  labels?: Partial<UiLabels>;
  /** Defers indicator measurement, for hosts that animate page changes. */
  scheduleMeasure?: (task: () => void) => void;
}>();

const labels = computed<UiLabels>(() => ({ ...DEFAULT_UI_LABELS, ...props.labels }));

/** Text Reka gives to assistive technology itself; its `locale` only covers formatting. */
const translations = computed(() => ({
  ...createDateSegmentTranslations(props.locale),
  dateFieldEmpty: labels.value.emptyValue,
  calendarLabel: labels.value.calendar,
  calendarPrev: labels.value.prevMonth,
  calendarNext: labels.value.nextMonth,
  numberFieldRoleDescription: labels.value.numberField,
  numberFieldIncrement: labels.value.increment,
  numberFieldDecrement: labels.value.decrement,
  toastLabel: labels.value.notification,
  toastViewportLabel: labels.value.notifications,
}));

setLucideProps({ strokeWidth: ICON_STROKE_WIDTH });
provideUiConfig({
  labels,
  scheduleMeasure: (task) => (props.scheduleMeasure ? props.scheduleMeasure(task) : task()),
});

const createId = () => useId();
</script>

<template>
  <ConfigProvider
    :use-id="createId"
    :locale="props.locale"
    :translations="translations"
    dir="ltr"
    :scroll-body="false"
  >
    <TooltipProvider :delay-duration="350" :skip-delay-duration="300">
      <slot />
    </TooltipProvider>
  </ConfigProvider>
</template>
