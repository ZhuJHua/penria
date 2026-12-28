<script setup lang="ts">
import type { ClassValue } from "clsx";
import type { Component } from "vue";
import { cn } from "./utils";

const props = withDefaults(
  defineProps<{
    icon: Component;
    size?: number;
    strokeWidth?: number;
    ariaHidden?: boolean | "true" | "false";
    class?: ClassValue;
  }>(),
  {
    ariaHidden: true,
  },
);
</script>

<template>
  <component
    :is="props.icon"
    :stroke-width="props.strokeWidth"
    :aria-hidden="props.ariaHidden"
    :class="cn('inline-block shrink-0', props.size === undefined && 'size-[1em]', props.class)"
    :style="
      props.size !== undefined ? { width: `${props.size}px`, height: `${props.size}px` } : undefined
    "
  />
</template>
