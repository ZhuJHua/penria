<script lang="ts">
import { cn, tv } from "./tv";

const fieldErrorVariants = tv({
  base: [
    "flex items-start gap-1.5 px-3 py-2 border border-danger-line rounded-control",
    "bg-danger-bg text-danger text-control wrap-anywhere",
    "transition-[color,background-color,border-color] duration-180 ease-out",
  ],
});
</script>

<script setup lang="ts">
import { computed, useSlots } from "vue";
import type { UiClassValue } from "./field-utils";
import SemanticIcon from "./SemanticIcon.vue";

const props = defineProps<{
  message?: string | null;
  hidden?: boolean;
  class?: UiClassValue;
}>();

const slots = useSlots();
const isEmpty = computed(() => {
  if (props.message?.trim()) return false;
  const vnodes = slots.default?.() ?? [];
  return vnodes.every((v) => {
    if (typeof v.children === "string") return v.children.trim().length === 0;
    return v.children == null;
  });
});
const isHidden = computed(() => Boolean(props.hidden) || isEmpty.value);
</script>

<template>
  <p v-if="!isHidden" role="alert" data-tone="error" :class="cn(fieldErrorVariants(), props.class)">
    <SemanticIcon v-if="!isEmpty" tone="error" class="mt-[0.3em]" />
    <span><slot>{{ props.message }}</slot></span>
  </p>
</template>
