<script lang="ts">
import { cn, tv } from "../tv";

const switchStyles = tv({
  slots: {
    wrapper: "flex items-start justify-between gap-3 min-w-0",
    copy: "grid gap-0.5 min-w-0",
    label: "text-interface leading-[1.5] text-ink font-ui-medium cursor-pointer",
    description: "text-meta leading-[1.55] text-metadata",
    track: [
      "relative inline-flex items-center shrink-0 mt-0.5 w-10 h-[22px] p-0.5 border border-control-edge rounded-control",
      "bg-inset transition-[background-color,border-color] duration-fast ease-ink",
      "not-aria-[invalid=true]:not-disabled:data-[state=checked]:border-ink data-[state=checked]:bg-ink",
      "disabled:border-hairline disabled:opacity-60 disabled:cursor-default",
    ],
    thumb: [
      "block size-4 rounded-[1px] bg-secondary shadow-[0_1px_2px_rgb(0_0_0/18%)]",
      "transition-[transform,background-color] duration-fast ease-ink",
      "data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-paper",
    ],
  },
  variants: {
    disabled: {
      true: {
        wrapper: "text-metadata",
        label: "cursor-default text-metadata",
      },
    },
    invalid: {
      true: {
        track: "border-danger-accent data-[state=checked]:border-danger-accent",
      },
    },
  },
});
</script>

<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from "reka-ui";
import { type ComponentPublicInstance, computed, ref, useId } from "vue";
import {
  controlHandle,
  type FieldControlProps,
  mergeAriaIds,
  resolveControlElement,
  type UiClassValue,
  useFieldControl,
} from "../field";

const props = withDefaults(
  defineProps<
    FieldControlProps & {
      modelValue: boolean;
      label: string;
      description?: string;
      class?: UiClassValue;
    }
  >(),
  { invalid: undefined },
);

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
}>();

// It carries its own label, so it never takes over the id a surrounding Field points at.
const fallbackId = useId();
const controlId = computed(() => props.id ?? fallbackId);
const descriptionId = computed(() =>
  props.description ? `${controlId.value}-description` : undefined,
);
const field = useFieldControl(props);
const switchRef = ref<ComponentPublicInstance | null>(null);
const styles = computed(() => switchStyles({ disabled: field.disabled, invalid: field.invalid }));

defineExpose(controlHandle(() => resolveControlElement<HTMLButtonElement>(switchRef.value)));
</script>

<template>
  <div :class="cn(styles.wrapper(), props.class)">
    <div :class="styles.copy()">
      <label :for="controlId" :class="styles.label()">{{ props.label }}</label>
      <p v-if="props.description" :id="descriptionId" :class="styles.description()">
        {{ props.description }}
      </p>
    </div>
    <SwitchRoot
      ref="switchRef"
      :id="controlId"
      :name="props.name"
      :model-value="props.modelValue"
      :disabled="field.disabled"
      :required="field.required"
      :aria-invalid="field.invalid ? 'true' : undefined"
      :aria-describedby="mergeAriaIds(descriptionId, field.describedBy)"
      :class="styles.track()"
      @update:model-value="emit('update:modelValue', $event)"
    >
      <SwitchThumb :class="styles.thumb()" />
    </SwitchRoot>
  </div>
</template>
