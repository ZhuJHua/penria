<script lang="ts">
import { cn, tv } from "./tv";

const switchStyles = tv({
  slots: {
    wrapper: "flex items-start justify-between gap-3 min-w-0",
    copy: "grid gap-0.5 min-w-0",
    label: "text-interface leading-[1.5] text-ink font-ui-medium cursor-pointer",
    description: "text-meta leading-[1.55] text-metadata",
    track: [
      "relative inline-flex items-center shrink-0 w-10 h-[22px] p-0.5 border border-control-edge rounded-control",
      "bg-inset transition-[background-color,border-color] duration-160 ease-ink",
      "not-aria-[invalid=true]:not-disabled:data-[state=checked]:border-ink data-[state=checked]:bg-ink",
      "disabled:border-hairline disabled:opacity-60 disabled:cursor-default",
    ],
    thumb: [
      "block size-4 rounded-[1px] bg-secondary shadow-[0_1px_2px_rgb(0_0_0/18%)]",
      "transition-[transform,background-color] duration-160 ease-ink",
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
    withText: {
      true: {
        track: "mt-0.5",
      },
    },
  },
});
</script>

<script setup lang="ts">
import { injectFieldRootContext, SwitchRoot, SwitchThumb } from "reka-ui";
import { type ComponentPublicInstance, computed, ref, useId, useSlots } from "vue";
import {
  type ControlHandle,
  mergeAriaIds,
  resolveControlElement,
  type UiClassValue,
} from "./field-utils";

const fallbackId = useId();
const slots = useSlots();

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    id?: string;
    name?: string;
    label?: string;
    description?: string;
    disabled?: boolean;
    required?: boolean;
    invalid?: boolean;
    describedBy?: string;
    ariaLabel?: string;
    class?: UiClassValue;
  }>(),
  {
    disabled: false,
    invalid: undefined,
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
}>();

const fieldContext = injectFieldRootContext(null);
const rootRef = ref<ComponentPublicInstance | HTMLElement | null>(null);

const isDisabled = computed(() => Boolean(props.disabled || fieldContext?.disabled.value));
const isRequired = computed(() => Boolean(props.required || fieldContext?.required.value));
const isInvalid = computed(() => props.invalid ?? fieldContext?.invalid.value ?? false);
const resolvedName = computed(() => props.name ?? fieldContext?.name.value);
const fieldDescribedBy = computed(() => fieldContext?.describedBy.value);

const resolvedId = computed(() => props.id ?? fieldContext?.fieldId.value ?? fallbackId);
const standaloneId = computed(() => props.id ?? fieldContext?.fieldId.value);
const descriptionId = computed(() => (props.description ? `${resolvedId.value}-desc` : undefined));
const resolvedDescribedBy = computed(() =>
  mergeAriaIds(props.describedBy, fieldDescribedBy.value, descriptionId.value),
);
const standaloneDescribedBy = computed(() =>
  mergeAriaIds(props.describedBy, fieldDescribedBy.value),
);
const hasText = computed(() => Boolean(props.label || props.description || slots.default));

const styles = computed(() =>
  switchStyles({
    disabled: isDisabled.value,
    invalid: isInvalid.value,
    withText: hasText.value,
  }),
);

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
  <div v-if="hasText" :class="cn(styles.wrapper(), props.class)">
    <div :class="styles.copy()">
      <label :for="resolvedId" :class="styles.label()">
        <slot>{{ props.label }}</slot>
      </label>
      <p v-if="props.description" :id="descriptionId" :class="styles.description()">
        {{ props.description }}
      </p>
    </div>
    <SwitchRoot
      ref="rootRef"
      :id="resolvedId"
      :name="resolvedName"
      :model-value="props.modelValue"
      :disabled="isDisabled"
      :required="isRequired"
      :aria-label="props.ariaLabel"
      :aria-invalid="isInvalid ? 'true' : undefined"
      :aria-describedby="resolvedDescribedBy"
      :data-invalid="isInvalid ? '' : undefined"
      :class="styles.track()"
      @update:model-value="emit('update:modelValue', $event)"
    >
      <SwitchThumb :class="styles.thumb()" />
    </SwitchRoot>
  </div>
  <SwitchRoot
    v-else
    ref="rootRef"
    :id="standaloneId"
    :name="resolvedName"
    :model-value="props.modelValue"
    :disabled="isDisabled"
    :required="isRequired"
    :aria-label="props.ariaLabel"
    :aria-invalid="isInvalid ? 'true' : undefined"
    :aria-describedby="standaloneDescribedBy"
    :data-invalid="isInvalid ? '' : undefined"
    :class="cn(styles.track(), props.class)"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <SwitchThumb :class="styles.thumb()" />
  </SwitchRoot>
</template>
