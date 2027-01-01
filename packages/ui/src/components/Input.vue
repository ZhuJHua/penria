<script lang="ts">
import { cn, controlStyles, tv } from "../tv";

const inputAffixStyles = tv({
  base: "inline-flex shrink-0 items-center text-secondary empty:hidden",
});
</script>

<script setup lang="ts">
import { computed, ref, type StyleValue, useSlots } from "vue";
import { controlHandle, type InputProps, useTextControl } from "../field";

defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<InputProps>(), { size: "default", invalid: undefined });
const model = defineModel<string>({ default: "" });
const slots = useSlots();
const control = useTextControl(props);
const inputRef = ref<HTMLInputElement | null>(null);

const styles = computed(() =>
  controlStyles({ size: props.size, monospace: Boolean(props.monospace) }),
);
const affixClass = inputAffixStyles();

const hasAffix = computed(() => Boolean(slots.prefix || slots.suffix));
defineExpose(controlHandle(() => inputRef.value));
</script>

<template>
  <div
    v-if="hasAffix"
    data-control=""
    :data-disabled="control.disabled ? '' : undefined"
    :data-invalid="control['aria-invalid'] ? '' : undefined"
    :style="$attrs.style as StyleValue"
    :class="cn(styles.shell(), props.class)"
  >
    <span v-if="slots.prefix" :class="affixClass">
      <slot name="prefix" />
    </span>
    <input
      ref="inputRef"
      v-model="model"
      v-bind="{ ...control, style: undefined }"
      data-control-inner=""
      :class="styles.innerInput()"
    >
    <span v-if="slots.suffix" :class="affixClass">
      <slot name="suffix" :disabled="control.disabled" />
    </span>
  </div>
  <input
    v-else
    ref="inputRef"
    v-model="model"
    v-bind="control"
    data-control=""
    :data-invalid="control['aria-invalid'] ? '' : undefined"
    :class="cn(styles.base(), props.class)"
  >
</template>
