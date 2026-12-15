<script setup lang="ts">
import { computed, useSlots } from "vue";
import FieldError from "./FieldError.vue";

const props = defineProps<{
  label?: string;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  hintId?: string;
  error?: string | null;
  errorId?: string;
  spanAll?: boolean;
}>();

const slots = useSlots();
const resolvedHintId = computed(
  () => props.hintId ?? (props.htmlFor ? `${props.htmlFor}-hint` : undefined),
);
const resolvedErrorId = computed(
  () => props.errorId ?? (props.htmlFor ? `${props.htmlFor}-error` : undefined),
);
</script>

<template>
  <div :class="['field', props.spanAll && 'span-all']">
    <label v-if="props.htmlFor" :for="props.htmlFor">
      <slot name="label">{{ props.label }}</slot>
      <span v-if="props.required" aria-hidden="true" style="margin-inline-start: 4px;">*</span>
    </label>
    <span v-else class="field-label">
      <slot name="label">{{ props.label }}</slot>
    </span>
    <slot />
    <span v-if="props.hint || slots.hint" class="meta" :id="resolvedHintId">
      <slot name="hint">{{ props.hint }}</slot>
    </span>
    <FieldError v-if="props.error" :id="resolvedErrorId">{{ props.error }}</FieldError>
  </div>
</template>
