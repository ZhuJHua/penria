<script setup lang="ts">
import { computed, resolveComponent } from "vue";

const props = withDefaults(
  defineProps<{
    href: string;
    variant?: "default" | "primary" | "quiet";
    tone?: "error";
    target?: string;
    rel?: string;
    external?: boolean;
  }>(),
  {
    variant: "default",
    external: false,
  },
);

const NuxtLinkComponent = resolveComponent("NuxtLink");

const variantClass = computed(() => {
  switch (props.variant) {
    case "primary":
      return "button primary";
    case "quiet":
      return "quiet";
    default:
      return "button";
  }
});

const useNativeAnchor = computed(
  () => props.external || Boolean(props.target) || !props.href.startsWith("/admin"),
);
</script>

<template>
  <component
    :is="useNativeAnchor ? 'a' : NuxtLinkComponent"
    :href="useNativeAnchor ? props.href : undefined"
    :to="useNativeAnchor ? undefined : props.href"
    :target="props.target"
    :rel="props.rel"
    :data-tone="props.tone"
    :class="variantClass"
  >
    <slot />
  </component>
</template>
