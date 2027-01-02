<script setup lang="ts">
import { Button, type ButtonVariant } from "@penria/ui";
import { computed, resolveComponent } from "vue";
import { resolveDocumentZone } from "#shared/lib/site";

const props = withDefaults(
  defineProps<{
    href: string;
    variant?: Exclude<ButtonVariant, "icon">;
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

const route = useRoute();
const NuxtLinkComponent = resolveComponent("NuxtLink");

const useNativeAnchor = computed(() => {
  if (props.external || props.target) return true;
  return resolveDocumentZone(props.href) !== resolveDocumentZone(route.path);
});
</script>

<template>
  <Button
    :as="useNativeAnchor ? 'a' : NuxtLinkComponent"
    :href="useNativeAnchor ? props.href : undefined"
    :to="useNativeAnchor ? undefined : props.href"
    :target="props.target"
    :rel="props.rel ?? (props.target === '_blank' ? 'noopener noreferrer' : undefined)"
    :variant="props.variant"
    :tone="props.tone"
  >
    <slot />
  </Button>
</template>
