<script setup lang="ts">
import { Search, X } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { injectFieldRootContext } from "reka-ui";
import { computed, ref, type StyleValue, useAttrs } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import { type ControlHandle, mergeAriaIds, type UiClassValue } from "./field-utils";
import Icon from "./Icon.vue";
import { cn, controlStyles } from "./tv";

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    clearLabel?: string;
    showIcon?: boolean;
    size?: "default" | "compact";
    invalid?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    required?: boolean;
    class?: UiClassValue;
  }>(),
  {
    showIcon: true,
    size: "default",
    invalid: undefined,
  },
);

const emit = defineEmits<{
  clear: [];
}>();

const model = defineModel<string>({ default: "" });
const attrs = useAttrs();
const field = injectFieldRootContext(null);
const { locale } = storeToRefs(useSiteStore());
const inputRef = ref<HTMLInputElement | null>(null);

const styles = computed(() => controlStyles({ size: props.size }));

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
    style: _style,
    type: _type,
    ...rest
  } = attrs;
  return rest;
});

const canClear = computed(() => Boolean(model.value) && !isDisabled.value && !props.readonly);
const resolvedClearLabel = computed(() => props.clearLabel ?? t(locale.value, "clearSearch"));

function handleClear() {
  if (!canClear.value) return;
  model.value = "";
  emit("clear");
  inputRef.value?.focus();
}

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
    data-control=""
    :data-disabled="isDisabled ? '' : undefined"
    :data-invalid="isInvalid ? '' : undefined"
    :style="attrs.style as StyleValue"
    :class="cn(styles.shell(), canClear && 'pe-1', props.class)"
  >
    <Icon v-if="props.showIcon" :icon="Search" :size="15" class="text-secondary" />
    <input
      ref="inputRef"
      v-model="model"
      v-bind="forwardedAttrs"
      :id="resolvedId"
      :name="resolvedName"
      data-control-inner=""
      type="search"
      :disabled="isDisabled"
      :readonly="props.readonly"
      :required="isRequired || undefined"
      :aria-invalid="isInvalid ? 'true' : undefined"
      :aria-describedby="resolvedDescribedBy"
      :class="
        styles.innerInput({
          class:
            '[&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none',
        })
      "
    >
    <button
      v-if="canClear"
      type="button"
      data-control-action=""
      :class="styles.action()"
      :aria-label="resolvedClearLabel"
      @click="handleClear"
    >
      <Icon :icon="X" :size="15" />
    </button>
  </div>
</template>
