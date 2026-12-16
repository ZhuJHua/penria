<script setup lang="ts">
import type { ClassValue } from "clsx";
import { useSlots } from "vue";
import { cn } from "./utils";

const props = defineProps<{
  legend?: string;
  description?: string;
  class?: ClassValue;
}>();

const slots = useSlots();
</script>

<template>
  <fieldset
    :class="cn('grid gap-4 items-start content-start border-0 m-0 p-0 min-w-0', props.class)"
  >
    <legend class="p-0 mb-1 font-serif text-[20px] leading-[1.4] font-reading-semibold text-ink">
      <slot name="legend">{{ props.legend }}</slot>
    </legend>
    <p
      v-if="props.description || slots.description"
      class="text-metadata font-sans text-[13px] leading-[1.65] font-ui-regular tabular-nums tracking-normal"
    >
      <slot name="description">{{ props.description }}</slot>
    </p>
    <slot />
  </fieldset>
</template>
