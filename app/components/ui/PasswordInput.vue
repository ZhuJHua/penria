<script setup lang="ts">
import { Eye, EyeOff } from "@lucide/vue";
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
    showLabel?: string;
    hideLabel?: string;
    size?: "default" | "compact";
    invalid?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    required?: boolean;
    class?: UiClassValue;
  }>(),
  {
    size: "default",
    invalid: undefined,
  },
);

const model = defineModel<string>({ default: "" });
const attrs = useAttrs();
const field = injectFieldRootContext(null);
const { locale } = storeToRefs(useSiteStore());
const revealed = ref(false);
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

const toggleLabel = computed(() =>
  revealed.value
    ? (props.hideLabel ?? t(locale.value, "hidePassword"))
    : (props.showLabel ?? t(locale.value, "showPassword")),
);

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
    :class="cn(styles.shell(), 'pe-1', props.class)"
  >
    <input
      ref="inputRef"
      v-model="model"
      v-bind="forwardedAttrs"
      :id="resolvedId"
      :name="resolvedName"
      data-control-inner=""
      :type="revealed ? 'text' : 'password'"
      :disabled="isDisabled"
      :readonly="props.readonly"
      :required="isRequired || undefined"
      :aria-invalid="isInvalid ? 'true' : undefined"
      :aria-describedby="resolvedDescribedBy"
      :class="styles.innerInput()"
    >
    <button
      type="button"
      data-control-action=""
      :class="styles.action()"
      :disabled="isDisabled"
      :aria-label="toggleLabel"
      :aria-pressed="revealed"
      @click="revealed = !revealed"
    >
      <Icon :icon="revealed ? EyeOff : Eye" :size="15" />
    </button>
  </div>
</template>
