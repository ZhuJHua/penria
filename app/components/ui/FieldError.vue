<script setup lang="ts">
import type { ClassValue } from "clsx";
import { computed, useSlots } from "vue";
import SemanticIcon from "./SemanticIcon.vue";
import { cn } from "./utils";

const props = defineProps<{
  message?: string | null;
  hidden?: boolean;
  class?: ClassValue;
}>();

const slots = useSlots();
const isEmpty = computed(() => {
  if (props.message) return false;
  const vnodes = slots.default?.() ?? [];
  return vnodes.every((v) => {
    if (typeof v.children === "string") return v.children.trim().length === 0;
    return v.children == null;
  });
});
const isHidden = computed(() => Boolean(props.hidden) || isEmpty.value);
</script>

<template>
  <p
    v-if="!isHidden"
    role="alert"
    data-tone="error"
    :class="
      cn(
        'flex items-start gap-1.5 px-3 py-2 border border-danger-line bg-danger-bg text-danger text-[14px] wrap-anywhere',
        props.class,
      )
    "
  >
    <SemanticIcon v-if="!isEmpty" tone="error" class="mt-[0.2em]" />
    <span><slot>{{ props.message }}</slot></span>
  </p>
</template>
