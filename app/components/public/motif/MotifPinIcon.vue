<script setup lang="ts">
import type { MotifId } from "#shared/schema";
import { getMotifVisualTheme } from "./registry";

const props = defineProps<{
  motif: MotifId;
}>();

const theme = computed(() => getMotifVisualTheme(props.motif));
</script>

<template>
  <span
    class="inline-flex items-center text-(--motif-primary,currentColor)"
    aria-hidden="true"
    v-html="theme.pinSvg"
  />
</template>
