<script setup lang="ts" generic="T extends string">
import { ref } from "vue";
import { useInkIndicator } from "./ink-motion";

export interface SegmentedOption<V extends string = string> {
  value: V;
  label: string;
  disabled?: boolean;
}

const props = defineProps<{
  groupId: string;
  label: string;
  options: readonly SegmentedOption<T>[];
  modelValue: T;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: T];
}>();

const groupRef = ref<HTMLDivElement | null>(null);
useInkIndicator(groupRef, () => props.modelValue, "fill");
</script>

<template>
  <fieldset class="od-fieldset">
    <legend class="sr-only">{{ props.label }}</legend>
    <div ref="groupRef" class="segmented" :data-ink-group="props.groupId">
      <button
        v-for="option in props.options"
        :key="option.value"
        type="button"
        class="filter"
        :aria-pressed="option.value === props.modelValue"
        :disabled="props.disabled || option.disabled"
        @click="emit('update:modelValue', option.value)"
      >
        {{ option.label }}
      </button>
    </div>
  </fieldset>
</template>
