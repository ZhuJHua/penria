<script setup lang="ts">
import type { ClassValue } from "clsx";
import { computed, resolveComponent } from "vue";
import { resolveDocumentZone } from "#shared/lib/site";
import { buttonVariants } from "./Button.vue";
import { cn } from "./utils";

const props = withDefaults(
  defineProps<{
    href: string;
    variant?: "default" | "primary" | "quiet";
    tone?: "error";
    target?: string;
    rel?: string;
    external?: boolean;
    class?: ClassValue;
  }>(),
  {
    variant: "default",
    external: false,
  },
);

const route = useRoute();
const NuxtLinkComponent = resolveComponent("NuxtLink");

const useNativeAnchor = computed(() => {
  if (props.external || props.target) return true;
  return resolveDocumentZone(props.href) !== "admin" || resolveDocumentZone(route.path) !== "admin";
});
</script>

<template>
  <component
    :is="useNativeAnchor ? 'a' : NuxtLinkComponent"
    :href="useNativeAnchor ? props.href : undefined"
    :to="useNativeAnchor ? undefined : props.href"
    :target="props.target"
    :rel="props.rel"
    :data-tone="props.tone"
    :class="cn(buttonVariants({ variant: props.variant, tone: props.tone }), props.class)"
  >
    <slot />
  </component>
</template>
