<script setup lang="ts">
import type { ClassValue } from "clsx";
import { computed, useSlots } from "vue";
import FieldError from "./FieldError.vue";
import { cn } from "./utils";

const FIELD_CONTROL_CLASSES = [
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:w-full",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:min-w-0",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:max-w-full",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:min-h-[42px]",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:px-2.5",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:py-2",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:border",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:border-hairline",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:rounded-[2px]",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:bg-paper",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:text-ink",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:transition-colors",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:duration-[180ms]",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:ease-out",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select):focus]:border-secondary",
  "[&_:is(input,textarea,select)[aria-invalid=true]]:border-danger-accent",
  "[&_:is(input,textarea,select)[aria-invalid=true]:focus]:border-danger-accent",
  "[&_textarea]:resize-y",
  "[&_textarea]:min-h-[88px]",
];

const props = defineProps<{
  label?: string;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  hintId?: string;
  error?: string | null;
  errorId?: string;
  spanAll?: boolean;
  class?: ClassValue;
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
  <div
    :class="
      cn(
        'grid gap-2 content-start min-w-0',
        FIELD_CONTROL_CLASSES,
        props.spanAll && 'col-span-full',
        props.class,
      )
    "
  >
    <label
      v-if="props.htmlFor"
      :for="props.htmlFor"
      class="inline-flex items-center text-[14px] text-secondary font-ui-medium [&>svg]:me-[5px]"
    >
      <slot name="label">{{ props.label }}</slot>
      <span v-if="props.required" aria-hidden="true" class="ms-1">*</span>
    </label>
    <span
      v-else
      class="inline-flex items-center text-[14px] text-secondary font-ui-medium [&>svg]:me-[5px]"
    >
      <slot name="label">{{ props.label }}</slot>
    </span>
    <slot />
    <span
      v-if="props.hint || slots.hint"
      :id="resolvedHintId"
      class="text-metadata font-sans text-[13px] leading-[1.65] font-ui-regular tabular-nums tracking-normal"
    >
      <slot name="hint">{{ props.hint }}</slot>
    </span>
    <FieldError v-if="props.error" :id="resolvedErrorId">{{ props.error }}</FieldError>
  </div>
</template>
