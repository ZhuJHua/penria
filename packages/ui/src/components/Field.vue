<script lang="ts">
import { cn, tv } from "../tv";

const fieldStyles = tv({
  slots: {
    root: "grid gap-2 content-start min-w-0",
    label: "inline-flex items-center text-control text-secondary font-ui-medium [&>svg]:me-[5px]",
    requiredMark: "ms-1",
    hint: "type-meta",
  },
  variants: {
    spanAll: {
      true: {
        root: "col-span-full",
      },
    },
  },
});
</script>

<script setup lang="ts">
import { FieldLabel, FieldRoot, useId } from "reka-ui";
import { computed } from "vue";
import { mergeAriaIds, provideFieldContext, type UiClassValue } from "../field";
import FieldError from "./FieldError.vue";

const props = defineProps<{
  disabled?: boolean;
  label?: string;
  htmlFor?: string;
  group?: boolean;
  required?: boolean;
  hint?: string;
  hintId?: string;
  error?: string | null;
  errorId?: string;
  spanAll?: boolean;
  class?: UiClassValue;
}>();

const slots = defineSlots<{
  default?: () => unknown;
  label?: () => unknown;
  hint?: () => unknown;
}>();

const styles = computed(() => fieldStyles({ spanAll: props.spanAll }));

const normalizedError = computed(() => props.error?.trim() ?? "");
const isInvalid = computed(() => normalizedError.value.length > 0);
const hasLabel = computed(() => Boolean(props.label || slots.label));
const nativeLabel = computed(() => !props.group && Boolean(props.htmlFor || slots.default));
const hasHint = computed(() => Boolean(props.hint || slots.hint));

// Reka registers descriptions after the control renders. Supply stable IDs during SSR too.
const generatedId = useId(undefined, "reka-field");
const id = computed(() => props.htmlFor || generatedId);
const labelId = computed(() => (hasLabel.value ? `${id.value}-label` : undefined));
const hintId = computed(() => props.hintId ?? `${id.value}-hint`);
const errorId = computed(() => props.errorId ?? `${id.value}-error`);
const describedBy = computed(() =>
  mergeAriaIds(
    hasHint.value ? hintId.value : undefined,
    isInvalid.value ? errorId.value : undefined,
  ),
);
provideFieldContext({
  id,
  labelId,
  describedBy,
  disabled: computed(() => props.disabled),
  required: computed(() => props.required),
  invalid: isInvalid,
});
</script>

<template>
  <FieldRoot
    :disabled="props.disabled"
    :required="props.required"
    :invalid="isInvalid"
    :class="cn(styles.root(), props.class)"
  >
    <FieldLabel
      v-if="hasLabel"
      :id="labelId"
      :as="nativeLabel ? 'label' : 'span'"
      :native-label="nativeLabel"
      :for="nativeLabel ? id : undefined"
      :class="styles.label()"
    >
      <slot name="label">{{ props.label }}</slot>
      <span v-if="props.required" aria-hidden="true" :class="styles.requiredMark()">*</span>
    </FieldLabel>

    <slot />

    <span v-if="hasHint" :id="hintId" :class="styles.hint()">
      <slot name="hint">{{ props.hint }}</slot>
    </span>
    <FieldError v-if="isInvalid" :id="errorId" :message="normalizedError" />
  </FieldRoot>
</template>
