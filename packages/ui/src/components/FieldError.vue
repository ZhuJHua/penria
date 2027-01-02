<script setup lang="ts">
import FeedbackNote from "./FeedbackNote.vue";

const props = defineProps<{
  message?: string | null;
}>();
</script>

<template>
  <FeedbackNote v-if="props.message" tone="error" role="alert">{{ props.message }}</FeedbackNote>
</template>
