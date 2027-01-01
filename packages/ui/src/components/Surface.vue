<script lang="ts">
import { cn, tv } from "../tv";

const surfaceVariants = tv({
  base: "grid gap-4 content-start min-w-0 px-4 py-3.5 bg-inset border border-hairline rounded-control",
});
</script>

<script setup lang="ts">
import type { UiClassValue } from "../field";

const props = withDefaults(defineProps<{ as?: string; class?: UiClassValue }>(), { as: "div" });
</script>

<template>
  <component :is="props.as" :class="cn(surfaceVariants(), props.class)">
    <slot />
  </component>
</template>
