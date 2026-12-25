<script setup lang="ts">
import type { MotifId } from "#shared/lib/motif";
import { MOTIF_FLEURON_SVGS } from "./icons";

const props = defineProps<{
  motif: MotifId;
}>();
</script>

<template>
  <div class="my-8 flex select-none items-center justify-center gap-3.5" aria-hidden="true">
    <span class="h-px w-12 bg-hairline" />
    <span
      class="inline-flex items-center text-(--motif-primary,var(--metadata))"
      v-html="MOTIF_FLEURON_SVGS[props.motif]"
    />
    <span class="h-px w-12 bg-hairline" />
  </div>
</template>
