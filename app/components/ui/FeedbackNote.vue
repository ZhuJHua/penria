<script lang="ts">
import { cn, tv } from "./tv";

const feedbackNoteVariants = tv({
  base: [
    "flex items-start gap-1.5 px-3 py-2 border border-hairline rounded-control",
    "bg-inset text-ink text-control wrap-anywhere",
    "transition-[color,background-color,border-color] duration-180 ease-out",
    "data-[tone]:border-feedback-line data-[tone]:bg-feedback-bg data-[tone]:text-feedback-text",
  ],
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
    class?: UiClassValue;
  }>(),
  {
    showIcon: true,
  },
);
</script>

<template>
  <p :data-tone="props.tone" :class="cn(feedbackNoteVariants(), props.class)">
    <SemanticIcon v-if="props.tone && props.showIcon" :tone="props.tone" class="mt-[0.3em]" />
    <span><slot /></span>
  </p>
</template>
