<script lang="ts">
import { cn, tv } from "./tv";

const numberInputStyles = tv({
  slots: {
    shell: "gap-0 px-0",
    decrement: "self-stretch min-w-9 h-auto rounded-none border-e border-hairline",
    input: "min-w-0 flex-1 bg-transparent px-2.5 text-center tabular-nums outline-none",
    increment: "self-stretch min-w-9 h-auto rounded-none border-s border-hairline",
  },
});
</script>

<script setup lang="ts">
import { Minus, Plus } from "@lucide/vue";
import { storeToRefs } from "pinia";
import {
  injectFieldRootContext,
  NumberFieldDecrement,
  NumberFieldIncrement,
  NumberFieldInput,
  NumberFieldRoot,
} from "reka-ui";
import { type ComponentPublicInstance, computed, ref } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import {
  type ControlHandle,
  resolveControlElement,
  type UiClassValue,
  useFieldControlId,
} from "./field-utils";
import Icon from "./Icon.vue";
import { controlStyles } from "./tv";

const props = withDefaults(
  defineProps<{
    modelValue: number | null;
    min?: number;
    max?: number;
    step?: number;
    id?: string;
    name?: string;
    placeholder?: string;
    disabled?: boolean;
    readonly?: boolean;
    required?: boolean;
    invalid?: boolean;
    describedBy?: string;
    disableWheelChange?: boolean;
    formatOptions?: Intl.NumberFormatOptions;
    locale?: string;
    decrementLabel?: string;
    incrementLabel?: string;
    size?: "default" | "compact";
    class?: UiClassValue;
  }>(),
  {
    step: 1,
    invalid: undefined,
    disableWheelChange: true,
    size: "default",
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: number | null];
}>();

const { locale: siteLocale } = storeToRefs(useSiteStore());
const fieldContext = injectFieldRootContext(null);
const inputRef = ref<ComponentPublicInstance | HTMLElement | null>(null);

const resolvedId = useFieldControlId(() => props.id);
const baseControl = computed(() => controlStyles({ size: props.size }));
const styles = numberInputStyles();
const isInvalid = computed(() => props.invalid ?? fieldContext?.invalid.value ?? false);

function normalizeValue(raw: number | undefined | null): number | null {
  if (raw === undefined || raw === null || Number.isNaN(raw) || !Number.isFinite(raw)) {
    return null;
  }
  let next = raw;
  if (props.min !== undefined && next < props.min) next = props.min;
  if (props.max !== undefined && next > props.max) next = props.max;
  return next;
}

function handleUpdate(value: number | undefined) {
  emit("update:modelValue", normalizeValue(value));
}

defineExpose<ControlHandle<HTMLInputElement>>({
  get element() {
    return resolveControlElement<HTMLInputElement>(inputRef.value);
  },
  focus(options?: FocusOptions) {
    resolveControlElement<HTMLInputElement>(inputRef.value)?.focus(options);
  },
  blur() {
    resolveControlElement<HTMLInputElement>(inputRef.value)?.blur();
  },
});
</script>

<template>
  <NumberFieldRoot
    :id="resolvedId"
    :name="props.name"
    :model-value="props.modelValue"
    :min="props.min"
    :max="props.max"
    :step="props.step"
    :disabled="props.disabled"
    :readonly="props.readonly"
    :required="props.required"
    :disable-wheel-change="props.disableWheelChange"
    :format-options="props.formatOptions"
    :locale="props.locale"
    data-control=""
    :data-invalid="isInvalid ? '' : undefined"
    :class="cn(baseControl.shell(), styles.shell(), props.class)"
    @update:model-value="handleUpdate"
  >
    <NumberFieldDecrement
      data-control-action=""
      :aria-label="props.decrementLabel ?? t(siteLocale, 'decrementValue')"
      :class="baseControl.action({ class: styles.decrement() })"
    >
      <Icon :icon="Minus" :size="14" />
    </NumberFieldDecrement>
    <NumberFieldInput
      ref="inputRef"
      data-control-inner=""
      :placeholder="props.placeholder"
      :aria-invalid="isInvalid ? 'true' : undefined"
      :aria-describedby="props.describedBy"
      :class="baseControl.innerInput({ class: styles.input() })"
    />
    <NumberFieldIncrement
      data-control-action=""
      :aria-label="props.incrementLabel ?? t(siteLocale, 'incrementValue')"
      :class="baseControl.action({ class: styles.increment() })"
    >
      <Icon :icon="Plus" :size="14" />
    </NumberFieldIncrement>
  </NumberFieldRoot>
</template>
