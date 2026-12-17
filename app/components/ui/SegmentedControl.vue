<script setup lang="ts" generic="T extends string">
import type { ClassValue } from "clsx";
import { ref } from "vue";
import { useInkIndicator } from "~/composables/useInkIndicator";
import { cn } from "./utils";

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
  class?: ClassValue;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: T];
}>();

const groupRef = ref<HTMLDivElement | null>(null);
useInkIndicator(
  groupRef,
  () => JSON.stringify([props.modelValue, ...props.options.map((o) => o.label)]),
  "fill",
);
</script>

<template>
  <fieldset :class="cn('border-0 m-0 p-0 min-w-0', props.class)">
    <legend class="sr-only">{{ props.label }}</legend>
    <div
      ref="groupRef"
      class="relative isolate group/ink flex flex-wrap gap-1"
      :data-ink-group="props.groupId"
      data-ink-pill=""
    >
      <button
        v-for="option in props.options"
        :key="option.value"
        type="button"
        :class="
          cn(
            'inline-flex items-center justify-center gap-1.5 flex-[0_1_auto] max-w-full text-start',
            'min-h-11 md:min-h-9 px-2 md:px-2.5 py-1 border border-hairline rounded-[2px]',
            'text-secondary text-[14px] font-ui-medium tracking-[0.02em] wrap-anywhere no-underline',
            'transition-[scale,color,background-color,border-color] duration-150 ease-ink',
            'motion-safe:active:not-disabled:scale-[0.985]',
            'hover:not-disabled:bg-inset hover:not-disabled:text-ink hover:not-disabled:no-underline',
            'group-data-[ink-ready]/ink:hover:not-disabled:bg-transparent group-data-[ink-ready]/ink:hover:not-disabled:text-ink',
            'aria-pressed:bg-inset aria-pressed:border-(--control-edge) aria-pressed:text-ink aria-pressed:font-ui-semibold',
            'group-data-[ink-ready]/ink:aria-pressed:bg-transparent',
            'disabled:text-metadata disabled:opacity-65 disabled:cursor-default',
          )
        "
        :aria-pressed="option.value === props.modelValue"
        :disabled="props.disabled || option.disabled"
        @click="emit('update:modelValue', option.value)"
      >
        {{ option.label }}
      </button>
    </div>
  </fieldset>
</template>
