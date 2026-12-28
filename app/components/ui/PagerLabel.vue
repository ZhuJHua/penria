<script setup lang="ts">
import { ArrowLeft, ArrowRight } from "@lucide/vue";

defineProps<{
  direction: "prev" | "next";
}>();

const arrowClass = "shrink-0 transition-transform duration-240 ease-ink";
</script>

<template>
  <span class="inline-flex items-center gap-1">
    <ArrowLeft
      v-if="direction === 'prev'"
      :size="14"
      :class="[
        arrowClass,
        '[@media(hover:hover)]:[:is(a,button:enabled):hover_&]:-translate-x-[3px]',
      ]"
      aria-hidden="true"
    />
    <slot />
    <ArrowRight
      v-if="direction === 'next'"
      :size="14"
      :class="[
        arrowClass,
        '[@media(hover:hover)]:[:is(a,button:enabled):hover_&]:translate-x-[3px]',
      ]"
      aria-hidden="true"
    />
  </span>
</template>
