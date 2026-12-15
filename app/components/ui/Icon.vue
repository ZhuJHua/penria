<script setup lang="ts">
import type { Component } from "vue";
import { ICON_STROKE_WIDTH } from "./field-utils";

const props = withDefaults(
  defineProps<{
    icon: Component;
    size?: number;
    strokeWidth?: number;
    ariaHidden?: boolean | "true" | "false";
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
    class="od-icon"
    :style="props.size !== undefined ? { '--od-icon-size': `${props.size}px` } : undefined"
  />
</template>
