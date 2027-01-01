<script lang="ts">
import { cn, tv } from "../tv";

const iconVariants = tv({
  base: "inline-block shrink-0",
  variants: {
    autoSize: {
      true: "size-[1em]",
    },
  },
});
</script>

<script setup lang="ts">
import type { Component } from "vue";
import { ICON_STROKE_WIDTH, type UiClassValue } from "../field";

const props = withDefaults(
  defineProps<{
    icon: Component;
    size?: number;
    strokeWidth?: number;
    class?: UiClassValue;
  }>(),
  {
    strokeWidth: ICON_STROKE_WIDTH,
  },
);
</script>

<template>
  <component
    :is="props.icon"
    :stroke-width="props.strokeWidth"
    aria-hidden="true"
    :class="cn(iconVariants({ autoSize: props.size === undefined }), props.class)"
    :style="
      props.size !== undefined ? { width: `${props.size}px`, height: `${props.size}px` } : undefined
    "
  />
</template>
