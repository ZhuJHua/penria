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
  <span class="semantic-stamp" :data-tone="props.tone">
    <SemanticIcon v-if="props.tone && props.showIcon" :tone="props.tone" />
    <slot />
  </span>
</template>
