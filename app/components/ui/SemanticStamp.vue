<script setup lang="ts">
import { cva } from "class-variance-authority";
import type { ClassValue } from "clsx";
import type { FeedbackTone } from "~/composables/useAdminLocale";
import SemanticIcon from "./SemanticIcon.vue";
import { cn } from "./utils";

const semanticStampVariants = cva(
  "inline-flex items-center gap-[5px] max-w-full w-fit px-1.5 py-px border font-sans text-[12px] leading-[1.55] font-ui-semibold wrap-anywhere",
  {
    variants: {
      toned: {
        false: "border-hairline text-metadata bg-transparent",
        true: "border-feedback-line text-feedback-text bg-feedback-bg",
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
    :class="cn(semanticStampVariants({ toned: Boolean(props.tone) }), props.class)"
  >
    <SemanticIcon v-if="props.tone && props.showIcon" :tone="props.tone" />
    <slot />
  </span>
</template>
