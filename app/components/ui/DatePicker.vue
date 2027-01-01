<script lang="ts">
export {
  formatLocalDateString,
  isDateSegmentsIncomplete,
  parseLocalDateString,
} from "./date-field-shared";
</script>

<script setup lang="ts">
import type { DateValue } from "@internationalized/date";
import { storeToRefs } from "pinia";
import { computed, ref } from "vue";
import { useSiteStore } from "~/stores/site";
import Calendar from "./Calendar.vue";
import DateFieldShell from "./DateFieldShell.vue";
import { formatLocalDateString, parseLocalDateString } from "./date-field-shared";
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

const { locale: siteLocale } = storeToRefs(useSiteStore());
const resolvedLocale = computed(() => props.locale ?? siteLocale.value);
const open = ref(false);
const shellRef = ref<InstanceType<typeof DateFieldShell> | null>(null);

const parsedModel = computed<DateValue | undefined>(() => parseLocalDateString(props.modelValue));
const parsedMin = computed<DateValue | undefined>(() => parseLocalDateString(props.min));
const parsedMax = computed<DateValue | undefined>(() => parseLocalDateString(props.max));

function handleFieldUpdate(value: DateValue | undefined) {
  emit("update:modelValue", formatLocalDateString(value));
}

function handleCalendarSelect(value: string) {
  shellRef.value?.setIncomplete(false);
  emit("update:modelValue", value);
  open.value = false;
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
    granularity="day"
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
    @clear="emit('update:modelValue', '')"
  >
    <template #popover>
      <Calendar
        :model-value="props.modelValue || null"
        :min="props.min"
        :max="props.max"
        :locale="resolvedLocale"
        :disabled="props.disabled"
        :readonly="props.readonly"
        :prev-month-label="props.prevMonthLabel"
        :next-month-label="props.nextMonthLabel"
        @update:model-value="handleCalendarSelect"
      />
    </template>
  </DateFieldShell>
</template>
