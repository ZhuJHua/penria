<script lang="ts">
import { cn, tv } from "./tv";

const checkboxStyles = tv({
  slots: {
    root: [
      "relative inline-grid place-items-center shrink-0 size-[18px] border border-control-edge rounded-control",
      "bg-paper text-paper transition-[background-color,border-color,color] duration-160 ease-ink",
      "hover:not-disabled:border-secondary",
      "not-disabled:data-[state=checked]:bg-ink not-disabled:data-[state=checked]:border-ink",
      "not-disabled:data-[state=indeterminate]:bg-ink not-disabled:data-[state=indeterminate]:border-ink",
      "disabled:border-hairline disabled:bg-inset disabled:text-metadata disabled:cursor-default",
      "disabled:data-[state=checked]:bg-inset disabled:data-[state=checked]:border-hairline",
      "disabled:data-[state=indeterminate]:bg-inset disabled:data-[state=indeterminate]:border-hairline",
    ],
    indicator: "inline-flex items-center justify-center text-current",
  },
  variants: {
    invalid: {
      true: {
        root: "border-danger-accent not-disabled:data-[state=checked]:border-danger-accent not-disabled:data-[state=indeterminate]:border-danger-accent",
      },
    },
  },
});
</script>

<script setup lang="ts">
import { Check, Minus } from "@lucide/vue";
import { CheckboxIndicator, CheckboxRoot, injectFieldRootContext } from "reka-ui";
import { type ComponentPublicInstance, computed, ref } from "vue";
import {
  type ControlHandle,
  resolveControlElement,
  type UiClassValue,
  useFieldControlId,
} from "./field-utils";
import Icon from "./Icon.vue";

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    indeterminate?: boolean;
    id?: string;
    name?: string;
    value?: string;
    disabled?: boolean;
    required?: boolean;
    invalid?: boolean;
    describedBy?: string;
    ariaLabel?: string;
    class?: UiClassValue;
  }>(),
  {
    indeterminate: false,
    disabled: false,
    invalid: undefined,
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
}>();

const fieldContext = injectFieldRootContext(null);
const rootRef = ref<ComponentPublicInstance | HTMLElement | null>(null);

const resolvedId = useFieldControlId(() => props.id);
const isInvalid = computed(() => props.invalid ?? fieldContext?.invalid.value ?? false);
const styles = computed(() => checkboxStyles({ invalid: isInvalid.value }));

const checkedState = computed<boolean | "indeterminate">(() =>
  props.indeterminate ? "indeterminate" : props.modelValue,
);

function handleUpdate(value: boolean | "indeterminate") {
  emit("update:modelValue", value === true);
}

defineExpose<ControlHandle<HTMLButtonElement>>({
  get element() {
    return resolveControlElement<HTMLButtonElement>(rootRef.value);
  },
  focus(options?: FocusOptions) {
    resolveControlElement<HTMLButtonElement>(rootRef.value)?.focus(options);
  },
  blur() {
    resolveControlElement<HTMLButtonElement>(rootRef.value)?.blur();
  },
});
</script>

<template>
  <CheckboxRoot
    ref="rootRef"
    :id="resolvedId"
    :name="props.name"
    :value="props.value"
    :model-value="checkedState"
    :disabled="props.disabled"
    :required="props.required"
    :aria-label="props.ariaLabel"
    :aria-invalid="isInvalid ? 'true' : undefined"
    :aria-describedby="props.describedBy"
    :data-invalid="isInvalid ? '' : undefined"
    :class="cn(styles.root(), props.class)"
    @update:model-value="handleUpdate"
  >
    <CheckboxIndicator :class="styles.indicator()">
      <Icon :icon="props.indeterminate ? Minus : Check" :size="12" :stroke-width="2.2" />
    </CheckboxIndicator>
  </CheckboxRoot>
</template>
