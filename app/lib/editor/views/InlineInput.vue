<script setup lang="ts">
import { ref } from "vue";

const props = defineProps<{
  modelValue: string;
  label: string;
  disabled: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: string | null];
}>();

/** The node keeps trimmed text; spaces still being typed live here until the field is left. */
const draft = ref<string | null>(null);

function handleInput(event: Event) {
  draft.value = (event.target as HTMLInputElement).value;
  emit("update:modelValue", draft.value.trim() || null);
}
</script>

<template>
  <input
    data-node-controls=""
    type="text"
    class="w-full min-w-0 border-0 border-b border-transparent bg-transparent py-0.5 outline-none transition-[border-color] duration-fast ease-ink placeholder:text-metadata focus:border-secondary disabled:opacity-60 disabled:cursor-default"
    :value="draft ?? props.modelValue"
    :placeholder="props.label"
    :aria-label="props.label"
    :disabled="props.disabled"
    @input="handleInput"
    @blur="draft = null"
  >
</template>
