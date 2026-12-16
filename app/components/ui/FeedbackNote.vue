<script setup lang="ts">
import { cva } from "class-variance-authority";
import type { ClassValue } from "clsx";
import type { FeedbackTone } from "~/composables/useAdminLocale";
import SemanticIcon from "./SemanticIcon.vue";
import { cn } from "./utils";

const feedbackNoteVariants = cva(
  "flex items-start gap-1.5 px-3 py-2 border text-[14px] wrap-anywhere",
  {
    variants: {
      toned: {
        false: "border-hairline bg-inset text-ink",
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
  <p
    :data-tone="props.tone"
    :class="cn(feedbackNoteVariants({ toned: Boolean(props.tone) }), props.class)"
  >
    <SemanticIcon v-if="props.tone && props.showIcon" :tone="props.tone" class="mt-[0.2em]" />
    <span><slot /></span>
  </p>
</template>
