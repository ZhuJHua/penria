<script lang="ts">
import { cn, tv } from "../tv";

const checkboxStyles = tv({
  slots: {
    root: [
      "relative inline-grid place-items-center shrink-0 size-[18px] border border-control-edge rounded-control",
      "bg-paper text-paper transition-[background-color,border-color,color] duration-fast ease-ink",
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
import { CheckboxIndicator, CheckboxRoot } from "reka-ui";
import { type ComponentPublicInstance, computed, ref } from "vue";
import {
  controlHandle,
  type FieldControlProps,
  resolveControlElement,
  type UiClassValue,
  useFieldControl,
} from "../field";
import Icon from "./Icon.vue";

const props = withDefaults(
  defineProps<
    FieldControlProps & {
      modelValue: boolean;
      indeterminate?: boolean;
      class?: UiClassValue;
    }
  >(),
  { invalid: undefined },
);

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
}>();

const field = useFieldControl(props);
const rootRef = ref<ComponentPublicInstance | null>(null);
const styles = computed(() => checkboxStyles({ invalid: field.invalid }));

const checkedState = computed<boolean | "indeterminate">(() =>
  props.indeterminate ? "indeterminate" : props.modelValue,
);

function handleUpdate(value: boolean | "indeterminate") {
  emit("update:modelValue", value === true);
}

defineExpose(controlHandle(() => resolveControlElement<HTMLButtonElement>(rootRef.value)));
</script>

<template>
  <CheckboxRoot
    ref="rootRef"
    :id="field.id"
    :name="props.name"
    :model-value="checkedState"
    :disabled="field.disabled"
    :required="field.required"
    :aria-invalid="field.invalid ? 'true' : undefined"
    :aria-describedby="field.describedBy"
    :data-invalid="field.invalid ? '' : undefined"
    :class="cn(styles.root(), props.class)"
    @update:model-value="handleUpdate"
  >
    <CheckboxIndicator :class="styles.indicator()">
      <Icon :icon="props.indeterminate ? Minus : Check" :size="12" :stroke-width="2.2" />
    </CheckboxIndicator>
  </CheckboxRoot>
</template>
