<script lang="ts">
import { cn, tv } from "./tv";

export interface FieldControlAttrs {
  id: string;
  disabled?: boolean;
  readonly?: boolean;
  required?: boolean;
  "aria-invalid"?: "true";
  "aria-describedby"?: string;
}

export interface FieldSlotProps {
  id: string;
  invalid: boolean;
  describedBy: string | undefined;
  controlAttrs: FieldControlAttrs;
}

const fieldStyles = tv({
  slots: {
    root: "grid gap-2 content-start min-w-0",
    label: "inline-flex items-center text-control text-secondary font-ui-medium [&>svg]:me-[5px]",
    requiredMark: "ms-1",
    hint: "text-metadata font-sans text-meta leading-[1.65] font-ui-regular tabular-nums tracking-normal",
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
import {
  FieldDescription,
  FieldLabel,
  FieldRoot,
  injectFieldRootContext,
  FieldError as RekaFieldError,
} from "reka-ui";
import { computed, defineComponent, useSlots, watch } from "vue";
import FieldError from "./FieldError.vue";
import { mergeAriaIds, type UiClassValue } from "./field-utils";

const props = defineProps<{
  disabled?: boolean;
  readonly?: boolean;
  label?: string;
  htmlFor?: string;
  name?: string;
  required?: boolean;
  hint?: string;
  hintId?: string;
  error?: string | null;
  errorId?: string;
  spanAll?: boolean;
  class?: UiClassValue;
}>();

defineSlots<{
  default?: (props: FieldSlotProps) => unknown;
  label?: () => unknown;
  hint?: () => unknown;
}>();

const slots = useSlots();
const styles = computed(() => fieldStyles({ spanAll: props.spanAll }));

const normalizedError = computed(() => props.error?.trim() ?? "");
const isInvalid = computed(() => normalizedError.value.length > 0);
const hasLabel = computed(() => Boolean(props.label || slots.label));
const hasControl = computed(() => Boolean(props.htmlFor || slots.default));
const hasHint = computed(() => Boolean(props.hint || slots.hint));

const FieldContextBridge = defineComponent({
  name: "PenriaFieldContextBridge",
  setup(_, { slots: bridgeSlots }) {
    const fieldContext = injectFieldRootContext();
    const defaultFieldId = fieldContext.fieldId.value;

    watch(
      () => props.htmlFor,
      (next) => {
        fieldContext.fieldId.value = next ?? defaultFieldId;
      },
      { immediate: true },
    );

    const controlId = computed(() => fieldContext.fieldId.value);
    const resolvedHintId = computed(() => props.hintId ?? `${controlId.value}-hint`);
    const resolvedErrorId = computed(() => props.errorId ?? `${controlId.value}-error`);
    const describedBy = computed(() =>
      mergeAriaIds(
        hasHint.value ? resolvedHintId.value : undefined,
        isInvalid.value ? resolvedErrorId.value : undefined,
        fieldContext.describedBy.value,
      ),
    );
    const controlAttrs = computed<FieldControlAttrs>(() => ({
      id: controlId.value,
      disabled: props.disabled || undefined,
      readonly: props.readonly || undefined,
      required: props.required || undefined,
      "aria-invalid": isInvalid.value ? "true" : undefined,
      "aria-describedby": describedBy.value,
    }));

    return () =>
      bridgeSlots.default?.({
        id: controlId.value,
        hintId: resolvedHintId.value,
        errorId: resolvedErrorId.value,
        describedBy: describedBy.value,
        controlAttrs: controlAttrs.value,
      });
  },
});
</script>

<template>
  <FieldRoot
    :name="props.name"
    :disabled="props.disabled"
    :required="props.required"
    :invalid="isInvalid"
    :class="cn(styles.root(), props.class)"
  >
    <FieldContextBridge v-slot="{ id, hintId, errorId, describedBy, controlAttrs }">
      <FieldLabel v-if="hasLabel && hasControl" :class="styles.label()">
        <slot name="label">{{ props.label }}</slot>
        <span v-if="props.required" aria-hidden="true" :class="styles.requiredMark()">*</span>
      </FieldLabel>
      <span v-else-if="hasLabel" :class="styles.label()">
        <slot name="label">{{ props.label }}</slot>
        <span v-if="props.required" aria-hidden="true" :class="styles.requiredMark()">*</span>
      </span>

      <slot
        :id="id"
        :invalid="isInvalid"
        :described-by="describedBy"
        :control-attrs="controlAttrs"
      />

      <FieldDescription v-if="hasHint" :key="hintId" :id="hintId" as="span" :class="styles.hint()">
        <slot name="hint">{{ props.hint }}</slot>
      </FieldDescription>

      <RekaFieldError v-if="isInvalid" :key="errorId" :id="errorId" :match="true" as-child>
        <FieldError :message="normalizedError" />
      </RekaFieldError>
    </FieldContextBridge>
  </FieldRoot>
</template>
