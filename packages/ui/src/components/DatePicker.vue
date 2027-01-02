<script setup lang="ts">
import type { DateValue } from "@internationalized/date";
import { computed, ref } from "vue";
import { formatLocalDateString, parseLocalDateString } from "../date-field";
import type { DateControlHandle, DatePickerProps } from "../field";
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
    granularity="day"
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
        :model-value="props.modelValue"
        :min="props.min"
        :max="props.max"
        :disabled="disabled"
        @update:model-value="handleCalendarSelect"
      />
    </template>
  </DateFieldShell>
</template>
