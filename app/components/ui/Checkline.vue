<script setup lang="ts">
const props = defineProps<{
  id?: string;
  name?: string;
  label?: string;
  modelValue: boolean;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
}>();

function onChange(event: Event) {
  const input = event.target as HTMLInputElement;
  emit("update:modelValue", input.checked);
}
</script>

<template>
  <label class="checkline">
    <input
      :id="props.id"
      :name="props.name"
      type="checkbox"
      :checked="props.modelValue"
      :disabled="props.disabled"
      @change="onChange"
    >
    <span><slot>{{ props.label }}</slot></span>
  </label>
</template>
