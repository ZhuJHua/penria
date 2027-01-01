<script lang="ts">
import { cn, tv } from "./tv";

const stampVariants = tv({
  base: [
    "inline-flex items-center gap-[5px] max-w-full w-fit px-1.5 py-px",
    "border border-hairline rounded-control bg-transparent text-metadata",
    "font-sans text-[12px] leading-[1.55] font-ui-semibold wrap-anywhere",
    "transition-[color,background-color,border-color] duration-180 ease-out",
    "data-[tone]:border-feedback-line data-[tone]:bg-feedback-bg data-[tone]:text-feedback-text",
  ],
  variants: {
    density: {
      default: "",
      compact: "gap-1 px-1 md:px-1.5 py-0.5 leading-[1.5] font-ui-medium",
    },
    nowrap: {
      true: "shrink-0 whitespace-nowrap [overflow-wrap:normal]",
    },
  },
  defaultVariants: {
    density: "default",
    nowrap: false,
  },
});
</script>

<script setup lang="ts">
import type { FeedbackTone } from "~/stores/toast";
import type { UiClassValue } from "./field-utils";
import SemanticIcon from "./SemanticIcon.vue";

const props = withDefaults(
  defineProps<{
    tone?: FeedbackTone;
    showIcon?: boolean;
    density?: "default" | "compact";
    nowrap?: boolean;
    class?: UiClassValue;
  }>(),
  {
    showIcon: true,
    density: "default",
    nowrap: false,
  },
);
</script>

<template>
  <span
    :data-tone="props.tone"
    :class="cn(stampVariants({ density: props.density, nowrap: props.nowrap }), props.class)"
  >
    <SemanticIcon v-if="props.tone && props.showIcon" :tone="props.tone" class="shrink-0" />
    <slot />
  </span>
</template>
