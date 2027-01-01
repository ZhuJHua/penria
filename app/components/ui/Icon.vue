<script lang="ts">
import { cn, tv } from "./tv";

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
import type { UiClassValue } from "./field-utils";

const props = withDefaults(
  defineProps<{
    icon: Component;
    size?: number;
    strokeWidth?: number;
    ariaHidden?: boolean | "true" | "false";
    class?: UiClassValue;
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
    :class="cn(iconVariants({ autoSize: props.size === undefined }), props.class)"
    :style="
      props.size !== undefined ? { width: `${props.size}px`, height: `${props.size}px` } : undefined
    "
  />
</template>
