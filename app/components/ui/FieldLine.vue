<script lang="ts">
import { cn, tv } from "./tv";

const fieldLineVariants = tv({
  base: [
    "flex flex-wrap md:flex-nowrap items-center gap-2 min-w-0",
    "[&>:is(input,select,pre,[data-control])]:flex-[1_1_120px] md:[&>:is(input,select,pre,[data-control])]:flex-1 [&>:is(input,select,pre,[data-control])]:min-w-0",
    "[&>:is(button,a)]:shrink-0",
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
  <div :class="cn(fieldLineVariants(), props.class)">
    <slot />
  </div>
</template>
