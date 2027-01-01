<script setup lang="ts">
import { Upload } from "@lucide/vue";
import { type Component, computed, ref, useId } from "vue";
import {
  controlHandle,
  type FieldControlProps,
  mergeAriaIds,
  resolveControlElement,
  type UiClassValue,
  useFieldControl,
} from "../field";
import Button, { type ButtonVariant } from "./Button.vue";
import Icon from "./Icon.vue";

const props = withDefaults(
  defineProps<
    Omit<FieldControlProps, "name" | "required"> & {
      label: string;
      icon?: Component;
      accept?: string;
      multiple?: boolean;
      variant?: ButtonVariant;
      class?: UiClassValue;
    }
  >(),
  {
    icon: () => Upload,
    invalid: undefined,
    variant: "default",
  },
);

const emit = defineEmits<{
  select: [files: File[]];
}>();

const field = useFieldControl(props);
const fallbackId = useId();
const buttonId = computed(() => field.id ?? fallbackId);
const buttonRef = ref<InstanceType<typeof Button> | null>(null);
const inputRef = ref<HTMLInputElement | null>(null);

function handleChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files ?? [])];
  // Picking the same file again must still fire a change.
  input.value = "";
  if (files.length > 0) emit("select", files);
}

defineExpose(controlHandle(() => resolveControlElement<HTMLButtonElement>(buttonRef.value)));
</script>

<template>
  <span :class="props.class">
    <input
      ref="inputRef"
      type="file"
      hidden
      :accept="props.accept"
      :multiple="props.multiple"
      :disabled="field.disabled"
      @change="handleChange"
    >
    <Button
      ref="buttonRef"
      :id="buttonId"
      :variant="props.variant"
      :tone="field.invalid ? 'error' : undefined"
      :disabled="field.disabled"
      :aria-labelledby="field.labelId ? mergeAriaIds(field.labelId, buttonId) : undefined"
      :aria-describedby="field.describedBy"
      @click="inputRef?.click()"
    >
      <Icon :icon="props.icon" :size="15" />
      {{ props.label }}
    </Button>
  </span>
</template>
