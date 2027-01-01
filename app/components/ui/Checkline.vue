<script lang="ts">
import { cn, tv } from "./tv";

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
import { injectFieldRootContext } from "reka-ui";
import { computed, useId } from "vue";
import Checkbox from "./Checkbox.vue";
import { type UiClassValue, useFieldControlId } from "./field-utils";

const fallbackId = useId();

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

const field = injectFieldRootContext(null);
const fieldControlId = useFieldControlId(() => props.id);
const resolvedId = computed(() => fieldControlId.value ?? fallbackId);
const isDisabled = computed(() => Boolean(props.disabled || field?.disabled.value));
const styles = computed(() => checklineStyles({ disabled: isDisabled.value }));
</script>

<template>
  <label :for="resolvedId" :class="cn(styles.label(), props.class)">
    <Checkbox
      :id="resolvedId"
      :name="props.name"
      :model-value="props.modelValue"
      :disabled="isDisabled"
      :class="styles.checkbox()"
      @update:model-value="emit('update:modelValue', $event)"
    />
    <span :class="styles.text()"><slot>{{ props.label }}</slot></span>
  </label>
</template>
