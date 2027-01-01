<script lang="ts">
import { cn, tv } from "../tv";

const numberInputStyles = tv({
  slots: {
    shell: "gap-0 px-0",
    decrement: "self-stretch min-w-button h-auto rounded-none border-e border-hairline",
    input: "min-w-0 flex-1 bg-transparent px-2.5 text-center tabular-nums outline-none",
    increment: "self-stretch min-w-button h-auto rounded-none border-s border-hairline",
  },
});
</script>

<script setup lang="ts">
import { Minus, Plus } from "@lucide/vue";
import {
  NumberFieldDecrement,
  NumberFieldIncrement,
  NumberFieldInput,
  NumberFieldRoot,
} from "reka-ui";
import { type ComponentPublicInstance, computed, ref } from "vue";
import { useUiLabel } from "../config";
import {
  controlHandle,
  type FieldControlProps,
  resolveControlElement,
  type UiClassValue,
  useFieldControl,
} from "../field";
import { controlStyles } from "../tv";
import Icon from "./Icon.vue";

const props = withDefaults(
  defineProps<
    FieldControlProps & {
      modelValue: number | null;
      min?: number;
      max?: number;
      step?: number;
      readonly?: boolean;
      size?: "default" | "compact";
      class?: UiClassValue;
    }
  >(),
  {
    step: 1,
    invalid: undefined,
    size: "default",
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: number | null];
}>();

const field = useFieldControl(props);
const decrementLabel = useUiLabel("decrement");
const incrementLabel = useUiLabel("increment");
const inputRef = ref<ComponentPublicInstance | null>(null);
const baseControl = computed(() => controlStyles({ size: props.size }));
const styles = numberInputStyles();

function handleUpdate(value: number | undefined) {
  emit("update:modelValue", value === undefined || Number.isNaN(value) ? null : value);
}

defineExpose(controlHandle(() => resolveControlElement<HTMLInputElement>(inputRef.value)));
</script>

<template>
  <NumberFieldRoot
    :id="field.id"
    :name="props.name"
    :model-value="props.modelValue"
    :min="props.min"
    :max="props.max"
    :step="props.step"
    :disabled="field.disabled"
    :readonly="props.readonly"
    :required="field.required"
    disable-wheel-change
    data-control=""
    :data-invalid="field.invalid ? '' : undefined"
    :class="cn(baseControl.shell(), styles.shell(), props.class)"
    @update:model-value="handleUpdate"
  >
    <NumberFieldDecrement
      data-control-action=""
      :aria-label="decrementLabel"
      :class="baseControl.action({ class: styles.decrement() })"
    >
      <Icon :icon="Minus" :size="14" />
    </NumberFieldDecrement>
    <NumberFieldInput
      ref="inputRef"
      data-control-inner=""
      :aria-invalid="field.invalid ? 'true' : undefined"
      :aria-describedby="field.describedBy"
      :class="baseControl.innerInput({ class: styles.input() })"
    />
    <NumberFieldIncrement
      data-control-action=""
      :aria-label="incrementLabel"
      :class="baseControl.action({ class: styles.increment() })"
    >
      <Icon :icon="Plus" :size="14" />
    </NumberFieldIncrement>
  </NumberFieldRoot>
</template>
