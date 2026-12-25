<script setup lang="ts">
import type { MotifId } from "#shared/lib/motif";
import { MOTIF_PIN_SVGS } from "./icons";

const props = defineProps<{
  motif: MotifId;
}>();
</script>

<template>
  <span
    class="inline-flex items-center text-(--motif-primary,currentColor)"
    aria-hidden="true"
    v-html="MOTIF_PIN_SVGS[props.motif]"
  />
</template>
