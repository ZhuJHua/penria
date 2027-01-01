<script lang="ts">
import { cn, controlStyles, overlayPanelVariants, tv } from "./tv";

export const SELECT_EMPTY_SENTINEL = "__penria_empty_option__";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  disabled?: boolean;
}

const selectStyles = tv({
  slots: {
    trigger: "inline-flex items-center justify-between gap-2 text-start",
    value: "min-w-0 flex-1 truncate",
    icon: "shrink-0 text-secondary",
    content: [
      overlayPanelVariants(),
      "min-w-(--reka-select-trigger-width) max-w-[min(360px,calc(100vw-24px))]",
      "max-h-[min(320px,var(--reka-select-content-available-height))] overflow-hidden",
    ],
    viewport:
      "p-1 max-h-[min(312px,var(--reka-select-content-available-height))] overflow-x-hidden overflow-y-auto overscroll-contain",
    item: [
      "relative flex items-center gap-2 min-h-9 pointer-coarse:min-h-11 ps-2.5 pe-8 py-1.5 rounded-control",
      "font-sans text-control leading-[1.45] text-ink select-none cursor-pointer outline-none",
      "data-[highlighted]:bg-inset data-[state=checked]:font-ui-medium",
      "data-[disabled]:text-metadata data-[disabled]:opacity-60 data-[disabled]:cursor-default",
    ],
    itemText: "min-w-0 wrap-anywhere",
    itemIndicator: "absolute end-2 inline-flex items-center text-ink",
  },
  variants: {
    placeholder: {
      true: {
        value: "text-metadata",
      },
    },
  },
});
</script>

<script setup lang="ts" generic="T extends string = string">
import { Check, ChevronDown } from "@lucide/vue";
import {
  type AcceptableValue,
  injectFieldRootContext,
  SelectContent,
  SelectIcon,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectViewport,
} from "reka-ui";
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
    options: readonly SelectOption<T>[];
    modelValue: T | null;
    emptyLabel?: string;
    emptyValue?: null | "";
    placeholder?: string;
    id?: string;
    name?: string;
    ariaLabel?: string;
    disabled?: boolean;
    required?: boolean;
    invalid?: boolean;
    describedBy?: string;
    size?: "default" | "compact";
    class?: UiClassValue;
  }>(),
  {
    emptyValue: null,
    invalid: undefined,
    size: "default",
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: T | null];
}>();

const fieldContext = injectFieldRootContext(null);
const triggerRef = ref<ComponentPublicInstance | HTMLElement | null>(null);

const resolvedId = useFieldControlId(() => props.id);
const isDisabled = computed(() => Boolean(props.disabled || fieldContext?.disabled.value));
const isRequired = computed(() => Boolean(props.required || fieldContext?.required.value));
const isInvalid = computed(() => props.invalid ?? fieldContext?.invalid.value ?? false);
const resolvedName = computed(() => props.name ?? fieldContext?.name.value);

const internalValue = computed<string | undefined>(() => {
  if (props.modelValue === null || props.modelValue === "") {
    return props.emptyLabel !== undefined ? SELECT_EMPTY_SENTINEL : undefined;
  }
  return props.modelValue;
});

// Compute selected label synchronously so SSR renders the active choice without waiting for SelectItem mount.
const selectedLabel = computed<string | null>(() => {
  if (props.modelValue === null || props.modelValue === "") {
    return props.emptyLabel ?? null;
  }
  return props.options.find((option) => option.value === props.modelValue)?.label ?? null;
});

const baseControl = computed(() => controlStyles({ size: props.size }));
const styles = computed(() => selectStyles({ placeholder: !selectedLabel.value }));

function handleUpdate(value: AcceptableValue) {
  if (value === undefined || value === null || value === SELECT_EMPTY_SENTINEL) {
    emit("update:modelValue", (props.emptyValue ?? null) as T | null);
    return;
  }
  emit("update:modelValue", String(value) as T);
}

defineExpose<ControlHandle<HTMLButtonElement>>({
  get element() {
    return resolveControlElement<HTMLButtonElement>(triggerRef.value);
  },
  focus(options?: FocusOptions) {
    resolveControlElement<HTMLButtonElement>(triggerRef.value)?.focus(options);
  },
  blur() {
    resolveControlElement<HTMLButtonElement>(triggerRef.value)?.blur();
  },
});
</script>

<template>
  <SelectRoot
    :model-value="internalValue"
    :name="resolvedName"
    :disabled="isDisabled"
    :required="isRequired"
    @update:model-value="handleUpdate"
  >
    <SelectTrigger
      ref="triggerRef"
      :id="resolvedId"
      data-control=""
      :aria-label="props.ariaLabel"
      :aria-invalid="isInvalid ? 'true' : undefined"
      :aria-describedby="props.describedBy"
      :data-invalid="isInvalid ? '' : undefined"
      :class="cn(baseControl.base(), styles.trigger(), props.class)"
    >
      <span :class="styles.value()">
        {{ selectedLabel ?? props.placeholder ?? "" }}
      </span>
      <SelectIcon as-child>
        <Icon :icon="ChevronDown" :size="15" :class="styles.icon()" />
      </SelectIcon>
    </SelectTrigger>

    <!-- Keep bodyLock disabled so opening a Select never triggers body scroll lock. -->
    <SelectPortal>
      <SelectContent
        position="popper"
        :side-offset="4"
        :collision-padding="8"
        :body-lock="false"
        data-select-content=""
        :class="styles.content()"
      >
        <SelectViewport :class="styles.viewport()">
          <SelectItem
            v-if="props.emptyLabel !== undefined"
            :value="SELECT_EMPTY_SENTINEL"
            :class="styles.item()"
          >
            <SelectItemText :class="styles.itemText()">{{ props.emptyLabel }}</SelectItemText>
            <SelectItemIndicator :class="styles.itemIndicator()">
              <Icon :icon="Check" :size="14" />
            </SelectItemIndicator>
          </SelectItem>

          <SelectItem
            v-for="option in props.options"
            :key="option.value"
            :value="option.value"
            :disabled="option.disabled"
            :class="styles.item()"
          >
            <SelectItemText :class="styles.itemText()">{{ option.label }}</SelectItemText>
            <SelectItemIndicator :class="styles.itemIndicator()">
              <Icon :icon="Check" :size="14" />
            </SelectItemIndicator>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
