<script setup lang="ts">
import { computed } from "vue";

export type ButtonVariant = "default" | "primary" | "quiet" | "icon";

const props = withDefaults(
  defineProps<{
    variant?: ButtonVariant;
    tone?: "error";
    type?: "button" | "submit" | "reset";
  }>(),
  {
    variant: "default",
    type: "button",
  },
);

const variantClass = computed(() => {
  switch (props.variant) {
    case "primary":
      return "button primary";
    case "quiet":
      return "quiet";
    case "icon":
      return "quiet icon-button";
    default:
      return "button";
  }
});
</script>

<template>
  <button :type="props.type" :data-tone="props.tone" :class="variantClass">
    <slot />
  </button>
</template>
