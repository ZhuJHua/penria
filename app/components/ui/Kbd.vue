<script lang="ts">
import { cn, tv } from "./tv";

const kbdVariants = tv({
  base: [
    "inline-flex items-center justify-center min-w-5 h-5 px-1",
    "border border-hairline rounded-control bg-inset",
    "font-mono text-[11px] leading-none font-ui-medium text-secondary tabular-nums",
  ],
});
</script>

<script setup lang="ts">
import type { UiClassValue } from "./field-utils";

const props = defineProps<{
  class?: UiClassValue;
}>();
</script>

<template>
  <kbd :class="cn(kbdVariants(), props.class)">
    <slot />
  </kbd>
</template>
