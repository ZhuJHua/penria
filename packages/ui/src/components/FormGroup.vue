<script lang="ts">
import { cn, tv } from "../tv";

const formGroupStyles = tv({
  slots: {
    fieldset: "grid gap-4 items-start content-start border-0 m-0 p-0 min-w-0",
    legend: "p-0 mb-1 font-serif text-heading-sm leading-[1.4] font-reading-semibold text-ink",
    description: "type-meta",
  },
});
</script>

<script setup lang="ts">
import type { UiClassValue } from "../field";

const props = defineProps<{
  legend?: string;
  description?: string;
  class?: UiClassValue;
}>();

const styles = formGroupStyles();
</script>

<template>
  <fieldset :class="cn(styles.fieldset(), props.class)">
    <legend v-if="props.legend" :class="styles.legend()">{{ props.legend }}</legend>
    <p v-if="props.description" :class="styles.description()">{{ props.description }}</p>
    <slot />
  </fieldset>
</template>
