<script lang="ts">
import { cn, controlStyles, tv } from "./tv";

const textareaVariants = tv({
  base: [controlStyles().base(), "min-h-[88px]"],
  variants: {
    autosize: {
      true: "resize-none overflow-hidden",
      false: "resize-y",
    },
    monospace: {
      true: "font-mono",
    },
  },
  defaultVariants: {
    autosize: false,
    monospace: false,
  },
});
</script>

<script setup lang="ts">
import { injectFieldRootContext } from "reka-ui";
import { computed, nextTick, onMounted, ref, useAttrs, watch } from "vue";
import { type ControlHandle, mergeAriaIds, type UiClassValue } from "./field-utils";

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    autosize?: boolean;
    monospace?: boolean;
    invalid?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    required?: boolean;
    rows?: number;
    class?: UiClassValue;
  }>(),
  {
    autosize: false,
    monospace: false,
    invalid: undefined,
  },
);

const model = defineModel<string>({ default: "" });
const attrs = useAttrs();
const field = injectFieldRootContext(null);
const textareaRef = ref<HTMLTextAreaElement | null>(null);

const resolvedId = computed(() => (attrs.id as string | undefined) ?? field?.fieldId.value);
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
const resolvedDescribedBy = computed(() =>
  mergeAriaIds(attrs["aria-describedby"] as string | undefined, field?.describedBy.value),
);

const forwardedAttrs = computed(() => {
  const {
    id: _id,
    name: _name,
    required: _required,
    "aria-invalid": _ariaInvalid,
    "aria-describedby": _ariaDescribedBy,
    ...rest
  } = attrs;
  return rest;
});

function syncHeight() {
  if (!props.autosize) return;
  const el = textareaRef.value;
  if (!el) return;
  el.style.height = "auto";
  if (el.scrollHeight > 0) {
    const borderY = el.offsetHeight - el.clientHeight;
    el.style.height = `${el.scrollHeight + borderY}px`;
  }
}

onMounted(() => {
  syncHeight();
});

watch(
  [model, () => props.autosize],
  async () => {
    if (!props.autosize) {
      if (textareaRef.value) textareaRef.value.style.height = "";
      return;
    }
    await nextTick();
    syncHeight();
  },
  { flush: "post" },
);

defineExpose<ControlHandle<HTMLTextAreaElement>>({
  get element() {
    return textareaRef.value;
  },
  focus(options?: FocusOptions) {
    textareaRef.value?.focus(options);
  },
  blur() {
    textareaRef.value?.blur();
  },
});
</script>

<template>
  <textarea
    ref="textareaRef"
    v-model="model"
    v-bind="forwardedAttrs"
    :id="resolvedId"
    :name="resolvedName"
    data-control=""
    :rows="props.rows"
    :disabled="isDisabled"
    :readonly="props.readonly"
    :required="isRequired || undefined"
    :aria-invalid="isInvalid ? 'true' : undefined"
    :aria-describedby="resolvedDescribedBy"
    :data-invalid="isInvalid ? '' : undefined"
    :class="
      cn(
        textareaVariants({
          autosize: props.autosize,
          monospace: props.monospace,
        }),
        props.class,
      )
    "
    @input="syncHeight"
  />
</template>
