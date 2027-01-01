<script lang="ts">
import { tv } from "../tv";

const pagerLabelStyles = tv({
  slots: {
    root: "inline-flex items-center gap-1",
    arrow: "shrink-0 transition-transform duration-240 ease-ink",
  },
  variants: {
    direction: {
      prev: {
        arrow: "[@media(hover:hover)]:[:is(a,button:enabled):hover_&]:-translate-x-[3px]",
      },
      next: {
        arrow: "[@media(hover:hover)]:[:is(a,button:enabled):hover_&]:translate-x-[3px]",
      },
    },
  },
});
</script>

<script setup lang="ts">
import { ArrowLeft, ArrowRight } from "@lucide/vue";
import { computed } from "vue";
import Icon from "./Icon.vue";

const props = defineProps<{
  direction: "prev" | "next";
}>();

const styles = computed(() => pagerLabelStyles({ direction: props.direction }));
</script>

<template>
  <span :class="styles.root()">
    <Icon v-if="props.direction === 'prev'" :icon="ArrowLeft" :size="14" :class="styles.arrow()" />
    <slot />
    <Icon v-if="props.direction === 'next'" :icon="ArrowRight" :size="14" :class="styles.arrow()" />
  </span>
</template>
