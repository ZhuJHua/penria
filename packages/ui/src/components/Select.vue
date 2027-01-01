<script lang="ts">
import { cn, controlStyles, overlayPanelVariants, tv } from "../tv";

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
      "relative flex items-center gap-2 min-h-button pointer-coarse:min-h-touch ps-2.5 pe-8 py-1.5 rounded-control",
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
    monospace: {
      true: {
        trigger: "font-mono",
      },
    },
  },
});
</script>

<script setup lang="ts" generic="T extends string, M extends T | null">
import { Check, ChevronDown } from "@lucide/vue";
import {
  type AcceptableValue,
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
  controlHandle,
  type FieldControlProps,
  resolveControlElement,
  type UiClassValue,
  useFieldControl,
} from "../field";
import Icon from "./Icon.vue";

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<
    FieldControlProps & {
      options: readonly SelectOption<T>[];
      modelValue: M;
      /** Adds a first option that stands for "no value" and emits `null`. */
      emptyLabel?: null extends M ? string : never;
      monospace?: boolean;
      size?: "default" | "compact";
      class?: UiClassValue;
    }
  >(),
  {
    invalid: undefined,
    size: "default",
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: M];
}>();

const field = useFieldControl(props);
const triggerRef = ref<ComponentPublicInstance | null>(null);

/** Reka renders the options even while closed, so they wait for focus (typing picks one), opening, or a form that needs them. */
const optionsMounted = ref(Boolean(props.name));

// Compute selected label synchronously so SSR renders the active choice without waiting for SelectItem mount.
const selectedLabel = computed(() =>
  props.modelValue === null
    ? props.emptyLabel
    : props.options.find((option) => option.value === props.modelValue)?.label,
);

const baseControl = computed(() => controlStyles({ size: props.size }));
const styles = computed(() =>
  selectStyles({ placeholder: !selectedLabel.value, monospace: props.monospace }),
);

function handleUpdate(value: AcceptableValue) {
  emit("update:modelValue", value as M);
}

defineExpose(controlHandle(() => resolveControlElement<HTMLButtonElement>(triggerRef.value)));
</script>

<template>
  <SelectRoot
    :model-value="props.modelValue"
    :name="props.name"
    :disabled="field.disabled"
    :required="field.required"
    @update:model-value="handleUpdate"
    @update:open="optionsMounted = true"
  >
    <SelectTrigger
      ref="triggerRef"
      v-bind="$attrs"
      :id="field.id"
      data-control=""
      :aria-invalid="field.invalid ? 'true' : undefined"
      :aria-describedby="field.describedBy"
      :class="cn(baseControl.base(), styles.trigger(), props.class)"
      @focus="optionsMounted = true"
    >
      <span :class="styles.value()">
        {{ selectedLabel }}
      </span>
      <SelectIcon as-child>
        <Icon :icon="ChevronDown" :size="15" :class="styles.icon()" />
      </SelectIcon>
    </SelectTrigger>

    <!-- Keep bodyLock disabled so opening a Select never triggers body scroll lock. -->
    <SelectPortal v-if="optionsMounted">
      <SelectContent
        position="popper"
        :side-offset="4"
        :collision-padding="8"
        :body-lock="false"
        data-select-content=""
        :class="styles.content()"
      >
        <SelectViewport :class="styles.viewport()">
          <SelectItem v-if="props.emptyLabel !== undefined" :value="null" :class="styles.item()">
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
