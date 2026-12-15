<script setup lang="ts">
import { computed, useSlots } from "vue";
import SemanticIcon from "./SemanticIcon.vue";

const props = defineProps<{
  message?: string | null;
  hidden?: boolean;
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
const isHidden = computed(() => props.hidden ?? isEmpty.value);
</script>

<template>
  <p class="field-error" role="alert" :hidden="isHidden">
    <SemanticIcon v-if="!isEmpty" tone="error" />
    <span><slot>{{ props.message }}</slot></span>
  </p>
</template>
