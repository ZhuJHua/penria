<script lang="ts">
import { cn, tv } from "../tv";

const checklineStyles = tv({
  slots: {
    label: "flex items-start gap-2.5 text-interface leading-[1.55] cursor-pointer select-none",
    checkbox: "mt-[3px]",
    text: "min-w-0",
  },
  variants: {
    disabled: {
      true: {
        label: "cursor-default text-metadata",
      },
    },
  },
});
</script>

<script setup lang="ts">
import { computed, useId } from "vue";
import type { UiClassValue } from "../field";
import Checkbox from "./Checkbox.vue";

const props = defineProps<{
  id?: string;
  name?: string;
  label?: string;
  modelValue: boolean;
  disabled?: boolean;
  class?: UiClassValue;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
}>();

// It carries its own label, so it never takes over the id a surrounding Field points at.
const fallbackId = useId();
const controlId = computed(() => props.id ?? fallbackId);
const styles = computed(() => checklineStyles({ disabled: props.disabled }));
</script>

<template>
  <label :for="controlId" :class="cn(styles.label(), props.class)">
    <Checkbox
      :id="controlId"
      :name="props.name"
      :model-value="props.modelValue"
      :disabled="props.disabled"
      :class="styles.checkbox()"
      @update:model-value="emit('update:modelValue', $event)"
    />
    <span :class="styles.text()"><slot>{{ props.label }}</slot></span>
  </label>
</template>
