<script setup lang="ts">
import { useAdminLocale } from "~/composables/useAdminLocale";
import SemanticIcon from "./SemanticIcon.vue";

const { toastItem } = useAdminLocale();
</script>

<template>
  <div
    v-if="toastItem"
    :key="toastItem.id"
    class="toast"
    role="status"
    aria-live="polite"
    :data-tone="toastItem.tone"
    :data-motion-leaving="toastItem.leaving ? '' : undefined"
  >
    <SemanticIcon v-if="toastItem.tone" :tone="toastItem.tone" />
    <span>{{ toastItem.message }}</span>
  </div>
</template>
