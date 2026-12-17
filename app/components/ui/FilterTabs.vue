<script setup lang="ts" generic="T extends string">
import type { ClassValue } from "clsx";
import { ref } from "vue";
import { useInkIndicator } from "~/composables/useInkIndicator";
import type { SegmentedOption } from "./SegmentedControl.vue";
import { cn } from "./utils";

const props = withDefaults(
  defineProps<{
    groupId: string;
    label: string;
    options: readonly SegmentedOption<T>[];
    modelValue: T;
    bordered?: boolean;
    class?: ClassValue;
  }>(),
  {
    bordered: true,
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: T];
}>();

const groupRef = ref<HTMLDivElement | null>(null);
useInkIndicator(
  groupRef,
  () => JSON.stringify([props.modelValue, ...props.options.map((o) => o.label)]),
  "underline",
);
</script>

<template>
  <fieldset :class="cn('border-0 m-0 p-0 min-w-0', props.class)">
    <legend class="sr-only">{{ props.label }}</legend>
    <div
      ref="groupRef"
      :class="
        cn(
          'relative isolate group/ink flex flex-wrap items-center gap-2 min-w-0',
          props.bordered &&
            'pb-4 border-b border-hairline transition-[border-color] duration-180 ease-out',
        )
      "
      :data-ink-group="props.groupId"
    >
      <button
        v-for="option in props.options"
        :key="option.value"
        type="button"
        :class="
          cn(
            'inline-flex items-center justify-center gap-1.5 min-h-11 md:min-h-9 px-2.5 py-1',
            'border border-transparent rounded-[2px] text-secondary text-[14px] font-ui-medium tracking-[0.02em] wrap-anywhere no-underline',
            'transition-[scale,color,background-color,border-color] duration-150 ease-ink',
            'motion-safe:active:not-disabled:scale-[0.985]',
            'hover:not-disabled:bg-inset hover:not-disabled:text-ink hover:not-disabled:no-underline',
            'group-data-[ink-ready]/ink:hover:not-disabled:bg-transparent group-data-[ink-ready]/ink:hover:not-disabled:text-ink',
            'aria-pressed:bg-inset aria-pressed:border-hairline aria-pressed:text-ink aria-pressed:font-ui-semibold',
            'group-data-[ink-ready]/ink:aria-pressed:bg-transparent group-data-[ink-ready]/ink:aria-pressed:border-transparent',
            'disabled:text-metadata disabled:opacity-65 disabled:cursor-default',
          )
        "
        :aria-pressed="option.value === props.modelValue"
        :disabled="option.disabled"
        @click="emit('update:modelValue', option.value)"
      >
        {{ option.label }}
      </button>
    </div>
  </fieldset>
</template>
