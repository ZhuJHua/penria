<script lang="ts">
import { cn, tv } from "../tv";

const feedbackNoteVariants = tv({
  base: [
    "flex items-start gap-1.5 px-3 py-2 border border-hairline rounded-control",
    "bg-inset text-ink text-control wrap-anywhere",
    "transition-[color,background-color,border-color] duration-theme ease-out",
    "data-[tone]:border-feedback-line data-[tone]:bg-feedback-bg data-[tone]:text-feedback-text",
  ],
});
</script>

<script setup lang="ts">
import type { FeedbackTone } from "../config";
import type { UiClassValue } from "../field";
import SemanticIcon from "./SemanticIcon.vue";

const props = defineProps<{
  tone?: FeedbackTone;
  class?: UiClassValue;
}>();
</script>

<template>
  <p :data-tone="props.tone" :class="cn(feedbackNoteVariants(), props.class)">
    <SemanticIcon v-if="props.tone" :tone="props.tone" class="mt-[0.3em]" />
    <span><slot /></span>
  </p>
</template>
