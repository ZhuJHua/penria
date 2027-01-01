<script lang="ts">
import { cn, tv } from "./tv";

const filePickerStyles = tv({
  slots: {
    root: "inline-flex items-center",
    input: "sr-only",
  },
});
</script>

<script setup lang="ts">
import { Upload } from "@lucide/vue";
import { injectFieldRootContext } from "reka-ui";
import { computed, ref } from "vue";
import Button, { type ButtonVariant } from "./Button.vue";
import { type ControlHandle, mergeAriaIds, type UiClassValue } from "./field-utils";
import Icon from "./Icon.vue";

const props = withDefaults(
  defineProps<{
    accept?: string;
    multiple?: boolean;
    disabled?: boolean;
    required?: boolean;
    invalid?: boolean;
    describedBy?: string;
    label?: string;
    variant?: ButtonVariant;
    id?: string;
    name?: string;
    class?: UiClassValue;
  }>(),
  {
    multiple: false,
    disabled: false,
    invalid: undefined,
    variant: "default",
  },
);

const emit = defineEmits<{
  select: [files: File[]];
}>();

const styles = filePickerStyles();
const field = injectFieldRootContext(null);
const wrapperRef = ref<HTMLElement | null>(null);
const inputRef = ref<HTMLInputElement | null>(null);

const resolvedId = computed(() => props.id ?? field?.fieldId.value);
const resolvedName = computed(() => props.name ?? field?.name.value);
const isDisabled = computed(() => Boolean(props.disabled || field?.disabled.value));
const isRequired = computed(() => Boolean(props.required || field?.required.value));
const isInvalid = computed(() => props.invalid ?? field?.invalid.value ?? false);
const resolvedDescribedBy = computed(() =>
  mergeAriaIds(props.describedBy, field?.describedBy.value),
);

function getFocusTarget(): HTMLElement | null {
  return (
    wrapperRef.value?.querySelector<HTMLElement>("button, [tabindex]:not([tabindex='-1'])") ??
    inputRef.value
  );
}

function open() {
  if (isDisabled.value) return;
  inputRef.value?.click();
}

function reset() {
  if (inputRef.value) {
    inputRef.value.value = "";
  }
}

function handleChange(event: Event) {
  const input = event.target as HTMLInputElement | null;
  const files = Array.from(input?.files ?? []);
  if (files.length > 0) {
    emit("select", files);
  }
  reset();
}

defineExpose<ControlHandle<HTMLInputElement> & { open(): void; reset(): void }>({
  get element() {
    return inputRef.value;
  },
  focus(options?: FocusOptions) {
    getFocusTarget()?.focus(options);
  },
  blur() {
    getFocusTarget()?.blur();
  },
  open,
  reset,
});
</script>

<template>
  <span ref="wrapperRef" :class="cn(styles.root(), props.class)">
    <input
      ref="inputRef"
      :id="resolvedId"
      :name="resolvedName"
      type="file"
      data-control-inner=""
      :class="styles.input()"
      tabindex="-1"
      aria-hidden="true"
      :accept="props.accept"
      :multiple="props.multiple"
      :disabled="isDisabled"
      :required="isRequired || undefined"
      @change="handleChange"
    >
    <slot
      :open="open"
      :disabled="isDisabled"
      :invalid="isInvalid"
      :described-by="resolvedDescribedBy"
    >
      <Button
        :variant="props.variant"
        :tone="isInvalid ? 'error' : undefined"
        :disabled="isDisabled"
        :aria-invalid="isInvalid ? 'true' : undefined"
        :aria-describedby="resolvedDescribedBy"
        @click="open"
      >
        <Icon :icon="Upload" :size="15" />
        <span v-if="props.label">{{ props.label }}</span>
      </Button>
    </slot>
  </span>
</template>
