<script lang="ts">
import { cn, controlStyles, tv } from "./tv";

const inputAffixStyles = tv({
  base: "inline-flex shrink-0 items-center text-secondary",
});
</script>

<script setup lang="ts">
import { injectFieldRootContext } from "reka-ui";
import { computed, ref, type StyleValue, useAttrs, useSlots } from "vue";
import {
  type ControlHandle,
  type UiClassValue,
  useFieldControlId,
  useFieldDescribedBy,
} from "./field-utils";

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    size?: "default" | "compact";
    invalid?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    required?: boolean;
    monospace?: boolean;
    class?: UiClassValue;
  }>(),
  {
    size: "default",
    invalid: undefined,
  },
);

const model = defineModel<string>({ default: "" });
const attrs = useAttrs();
const slots = useSlots();
const field = injectFieldRootContext(null);
const inputRef = ref<HTMLInputElement | null>(null);

const styles = computed(() =>
  controlStyles({ size: props.size, monospace: Boolean(props.monospace) }),
);
const affixClass = inputAffixStyles();

const hasAffix = computed(() => Boolean(slots.prefix || slots.suffix));
const resolvedId = useFieldControlId(() => attrs.id as string | undefined);
const resolvedName = computed(() => (attrs.name as string | undefined) ?? field?.name.value);
const isDisabled = computed(() => Boolean(props.disabled || field?.disabled.value));
const isRequired = computed(() =>
  Boolean(
    props.required || attrs.required === "" || attrs.required === true || field?.required.value,
  ),
);
const isInvalid = computed(
  () =>
    props.invalid ??
    (attrs["aria-invalid"] === true || attrs["aria-invalid"] === "true" ? true : undefined) ??
    field?.invalid.value ??
    false,
);
const resolvedDescribedBy = useFieldDescribedBy(
  () => attrs["aria-describedby"] as string | undefined,
);

const forwardedAttrs = computed(() => {
  const {
    id: _id,
    name: _name,
    required: _required,
    "aria-invalid": _ariaInvalid,
    "aria-describedby": _ariaDescribedBy,
    style,
    ...rest
  } = attrs;
  return hasAffix.value ? rest : { ...rest, style };
});

defineExpose<ControlHandle<HTMLInputElement>>({
  get element() {
    return inputRef.value;
  },
  focus(options?: FocusOptions) {
    inputRef.value?.focus(options);
  },
  blur() {
    inputRef.value?.blur();
  },
});
</script>

<template>
  <div
    v-if="hasAffix"
    data-control=""
    :data-disabled="isDisabled ? '' : undefined"
    :data-invalid="isInvalid ? '' : undefined"
    :style="attrs.style as StyleValue"
    :class="cn(styles.shell(), props.class)"
  >
    <span v-if="slots.prefix" :class="affixClass">
      <slot name="prefix" />
    </span>
    <input
      ref="inputRef"
      v-model="model"
      v-bind="forwardedAttrs"
      :id="resolvedId"
      :name="resolvedName"
      data-control-inner=""
      :disabled="isDisabled"
      :readonly="props.readonly"
      :required="isRequired || undefined"
      :aria-invalid="isInvalid ? 'true' : undefined"
      :aria-describedby="resolvedDescribedBy"
      :class="styles.innerInput()"
    >
    <span v-if="slots.suffix" :class="affixClass">
      <slot name="suffix" />
    </span>
  </div>
  <input
    v-else
    ref="inputRef"
    v-model="model"
    v-bind="forwardedAttrs"
    :id="resolvedId"
    :name="resolvedName"
    data-control=""
    :disabled="isDisabled"
    :readonly="props.readonly"
    :required="isRequired || undefined"
    :aria-invalid="isInvalid ? 'true' : undefined"
    :aria-describedby="resolvedDescribedBy"
    :data-invalid="isInvalid ? '' : undefined"
    :class="cn(styles.base(), props.class)"
  >
</template>
