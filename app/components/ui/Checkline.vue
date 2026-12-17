<script setup lang="ts">
import type { ClassValue } from "clsx";
import { useId } from "vue";
import { cn } from "./utils";

const fallbackId = useId();

const props = defineProps<{
  id?: string;
  name?: string;
  label?: string;
  modelValue: boolean;
  disabled?: boolean;
  class?: ClassValue;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
}>();

function onChange(event: Event) {
  const input = event.target as HTMLInputElement;
  emit("update:modelValue", input.checked);
}
</script>

<template>
  <label
    :class="
      cn(
        'flex items-start gap-2 text-[15px] cursor-pointer',
        props.disabled && 'cursor-default text-metadata',
        props.class,
      )
    "
  >
    <input
      :id="props.id ?? fallbackId"
      :name="props.name"
      type="checkbox"
      :checked="props.modelValue"
      :disabled="props.disabled"
      class="mt-[0.42em] size-[1em] shrink-0 accent-ink"
      @change="onChange"
    >
    <span><slot>{{ props.label }}</slot></span>
  </label>
</template>
