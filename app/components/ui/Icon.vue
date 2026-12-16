<script setup lang="ts">
import type { ClassValue } from "clsx";
import type { Component } from "vue";
import { ICON_STROKE_WIDTH } from "./field-utils";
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
    strokeWidth: ICON_STROKE_WIDTH,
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
