<script lang="ts">
import { tv } from "./tv";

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

const props = defineProps<{
  direction: "prev" | "next";
}>();

const styles = computed(() => pagerLabelStyles({ direction: props.direction }));
</script>

<template>
  <span :class="styles.root()">
    <ArrowLeft
      v-if="props.direction === 'prev'"
      :size="14"
      :class="styles.arrow()"
      aria-hidden="true"
    />
    <slot />
    <ArrowRight
      v-if="props.direction === 'next'"
      :size="14"
      :class="styles.arrow()"
      aria-hidden="true"
    />
  </span>
</template>
