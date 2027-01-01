<script lang="ts">
import { cn, tv } from "../tv";

const disclosureStyles = tv({
  slots: {
    root: "group/disclosure min-w-0",
    summary: [
      "inline-flex items-center gap-1.5 w-fit min-h-quiet pointer-coarse:min-h-touch cursor-pointer list-none [&::-webkit-details-marker]:hidden",
      "font-sans font-ui-medium text-meta leading-[1.5] text-secondary hover:text-ink transition-colors duration-fast ease-ink",
    ],
    marker: "transition-transform duration-fast ease-ink group-open/disclosure:rotate-90",
  },
});
</script>

<script setup lang="ts">
import { ChevronRight } from "@lucide/vue";
import type { UiClassValue } from "../field";
import Icon from "./Icon.vue";

const props = defineProps<{ label: string; class?: UiClassValue }>();

/** Native details keeps working before hydration and with find-in-page. */
const open = defineModel<boolean>("open", { default: false });

const styles = disclosureStyles();

function handleToggle(event: Event) {
  open.value = (event.currentTarget as HTMLDetailsElement).open;
}
</script>

<template>
  <details :class="cn(styles.root(), props.class)" :open="open" @toggle="handleToggle">
    <summary :class="styles.summary()">
      <Icon :icon="ChevronRight" :size="14" :class="styles.marker()" />
      {{ props.label }}
    </summary>
    <slot />
  </details>
</template>
