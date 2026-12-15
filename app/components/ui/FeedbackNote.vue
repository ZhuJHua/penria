<script setup lang="ts">
import type { FeedbackTone } from "~/composables/useAdminLocale";
import SemanticIcon from "./SemanticIcon.vue";

const props = withDefaults(
  defineProps<{
    tone?: FeedbackTone;
    showIcon?: boolean;
  }>(),
  {
    showIcon: true,
  },
);
</script>

<template>
  <p class="feedback-note" :data-tone="props.tone">
    <SemanticIcon v-if="props.tone && props.showIcon" :tone="props.tone" />
    <span><slot /></span>
  </p>
</template>
