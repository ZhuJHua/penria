<script setup lang="ts">
import { cva } from "class-variance-authority";
import type { ClassValue } from "clsx";
import type { FeedbackTone } from "~/composables/useAdminLocale";
import SemanticIcon from "./SemanticIcon.vue";
import { cn } from "./utils";

const serviceStampVariants = cva(
  [
    "inline-flex items-center gap-1 shrink-0 whitespace-nowrap border px-1 md:px-1.5 py-0.5",
    "font-sans text-[12px] leading-[1.5] font-ui-medium transition-colors duration-[180ms] ease-out",
  ],
  {
    variants: {
      toned: {
        false: "border-hairline bg-transparent text-metadata",
        true: "border-feedback-line bg-feedback-bg text-feedback-text",
      },
    },
    defaultVariants: {
      toned: false,
    },
  },
);

const props = withDefaults(
  defineProps<{
    tone?: FeedbackTone;
    showIcon?: boolean;
    class?: ClassValue;
  }>(),
  {
    showIcon: true,
  },
);
</script>

<template>
  <span
    :data-tone="props.tone"
    :class="cn(serviceStampVariants({ toned: Boolean(props.tone) }), props.class)"
  >
    <SemanticIcon v-if="props.tone && props.showIcon" :tone="props.tone" />
    <slot />
  </span>
</template>
