<script setup lang="ts">
import type { MotifId } from "#shared/schema";
import { getMotifVisualTheme } from "./registry";

const props = defineProps<{
  motif: MotifId;
}>();

const theme = computed(() => getMotifVisualTheme(props.motif));
</script>

<template>
  <div class="my-8 flex select-none items-center justify-center gap-3.5" aria-hidden="true">
    <span class="h-px w-12 bg-hairline" />
    <span
      class="inline-flex items-center text-(--motif-primary,var(--metadata))"
      v-html="theme.fleuronSvg"
    />
    <span class="h-px w-12 bg-hairline" />
  </div>
</template>
