<script lang="ts">
import { injectFieldRootContext } from "reka-ui";
import { computed, defineComponent, type SlotsType } from "vue";
import { mergeAriaIds, provideFieldBridgeContext, type UiClassValue } from "./field-utils";
import { cn, tv } from "./tv";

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

const FieldContextBridge = defineComponent({
  name: "PenriaFieldContextBridge",
  props: {
    htmlFor: String,
    hintId: String,
    errorId: String,
    hasLabel: Boolean,
    hasHint: Boolean,
    isInvalid: Boolean,
  },
  slots: Object as SlotsType<{
    default?: (props: {
      id: string;
      labelId: string | undefined;
      hintId: string;
      errorId: string;
    }) => unknown;
  }>,
  setup(bridgeProps, { slots: bridgeSlots }) {
    const fieldContext = injectFieldRootContext();
    const id = computed(() => bridgeProps.htmlFor || fieldContext.fieldId.value);
    const labelId = computed(() => (bridgeProps.hasLabel ? `${id.value}-label` : undefined));
    const hintId = computed(() => bridgeProps.hintId ?? `${id.value}-hint`);
    const errorId = computed(() => bridgeProps.errorId ?? `${id.value}-error`);
    const describedBy = computed(() =>
      mergeAriaIds(
        bridgeProps.hasHint ? hintId.value : undefined,
        bridgeProps.isInvalid ? errorId.value : undefined,
        fieldContext.describedBy.value,
      ),
    );

    provideFieldBridgeContext({ id, labelId, describedBy });

    return () =>
      bridgeSlots.default?.({
        id: id.value,
        labelId: labelId.value,
        hintId: hintId.value,
        errorId: errorId.value,
      });
  },
});
</script>

<script setup lang="ts">
import { FieldDescription, FieldLabel, FieldRoot, FieldError as RekaFieldError } from "reka-ui";
import { useSlots } from "vue";
import FieldError from "./FieldError.vue";

const props = defineProps<{
  disabled?: boolean;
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
  default?: () => unknown;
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

function isFieldGroupSlot(): boolean {
  return (
    slots
      .default?.()
      .some((v) => typeof v.type === "object" && v.type !== null && "fieldGroup" in v.type) ?? false
  );
}
</script>

<template>
  <FieldRoot
    :name="props.name"
    :disabled="props.disabled"
    :required="props.required"
    :invalid="isInvalid"
    :class="cn(styles.root(), props.class)"
  >
    <FieldContextBridge
      v-slot="{ id, labelId, hintId, errorId }"
      :html-for="props.htmlFor"
      :hint-id="props.hintId"
      :error-id="props.errorId"
      :has-label="hasLabel"
      :has-hint="hasHint"
      :is-invalid="isInvalid"
    >
      <FieldLabel
        v-if="hasLabel && isFieldGroupSlot()"
        :id="labelId"
        as="span"
        :native-label="false"
        :class="styles.label()"
      >
        <slot name="label">{{ props.label }}</slot>
        <span v-if="props.required" aria-hidden="true" :class="styles.requiredMark()">*</span>
      </FieldLabel>
      <FieldLabel
        v-else-if="hasLabel && hasControl"
        :id="labelId"
        :for="id"
        :class="styles.label()"
      >
        <slot name="label">{{ props.label }}</slot>
        <span v-if="props.required" aria-hidden="true" :class="styles.requiredMark()">*</span>
      </FieldLabel>
      <span v-else-if="hasLabel" :id="labelId" :class="styles.label()">
        <slot name="label">{{ props.label }}</slot>
        <span v-if="props.required" aria-hidden="true" :class="styles.requiredMark()">*</span>
      </span>

      <slot />

      <FieldDescription v-if="hasHint" :key="hintId" :id="hintId" as="span" :class="styles.hint()">
        <slot name="hint">{{ props.hint }}</slot>
      </FieldDescription>

      <RekaFieldError v-if="isInvalid" :key="errorId" :id="errorId" :match="true" as-child>
        <FieldError :message="normalizedError" />
      </RekaFieldError>
    </FieldContextBridge>
  </FieldRoot>
</template>
