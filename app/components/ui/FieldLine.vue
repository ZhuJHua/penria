<script setup lang="ts">
import type { ClassValue } from "clsx";
import { cn } from "./utils";

const props = defineProps<{
  class?: ClassValue;
}>();
</script>

<template>
  <div
    :class="
      cn(
        'flex flex-wrap md:flex-nowrap items-center gap-2 min-w-0',
        '[&>:is(input,select,pre)]:flex-[1_1_120px] md:[&>:is(input,select,pre)]:flex-1 [&>:is(input,select,pre)]:min-w-0',
        '[&>:is(button,a)]:shrink-0',
        props.class,
      )
    "
  >
    <slot />
  </div>
</template>
