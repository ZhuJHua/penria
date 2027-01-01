<script lang="ts">
import { cn, tv } from "./tv";

const formGroupStyles = tv({
  slots: {
    fieldset: "grid gap-4 items-start content-start border-0 m-0 p-0 min-w-0",
    legend: "p-0 mb-1 font-serif text-[20px] leading-[1.4] font-reading-semibold text-ink",
    description:
      "text-metadata font-sans text-meta leading-[1.65] font-ui-regular tabular-nums tracking-normal",
  },
});
</script>

<script setup lang="ts">
import { useSlots } from "vue";
import type { UiClassValue } from "./field-utils";

const props = defineProps<{
  legend?: string;
  description?: string;
  class?: UiClassValue;
}>();

const slots = useSlots();
const styles = formGroupStyles();
</script>

<template>
  <fieldset :class="cn(styles.fieldset(), props.class)">
    <legend v-if="props.legend || slots.legend" :class="styles.legend()">
      <slot name="legend">{{ props.legend }}</slot>
    </legend>
    <p v-if="props.description || slots.description" :class="styles.description()">
      <slot name="description">{{ props.description }}</slot>
    </p>
    <slot />
  </fieldset>
</template>
