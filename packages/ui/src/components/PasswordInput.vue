<script setup lang="ts">
import { Eye, EyeOff } from "@lucide/vue";
import { computed, ref } from "vue";
import { useUiLabel } from "../config";
import { type ControlHandle, controlHandle, type InputProps } from "../field";
import { cn, controlStyles } from "../tv";
import Icon from "./Icon.vue";
import Input from "./Input.vue";

defineOptions({ inheritAttrs: false });

const {
  showLabel,
  hideLabel,
  invalid = undefined,
  class: className,
  ...inputProps
} = defineProps<
  InputProps & {
    showLabel?: string;
    hideLabel?: string;
  }
>();

const model = defineModel<string>({ default: "" });
const inputRef = ref<ControlHandle<HTMLInputElement> | null>(null);
const actionClass = controlStyles().action();

defineExpose(controlHandle(() => inputRef.value?.element ?? null));

const revealed = ref(false);
const showText = useUiLabel("showPassword", () => showLabel);
const hideText = useUiLabel("hidePassword", () => hideLabel);
const toggleLabel = computed(() => (revealed.value ? hideText.value : showText.value));
</script>

<template>
  <Input
    ref="inputRef"
    v-bind="{ ...$attrs, ...inputProps }"
    v-model="model"
    :invalid="invalid"
    :class="cn('pe-1', className)"
    :type="revealed ? 'text' : 'password'"
  >
    <template #suffix="{ disabled }">
      <button
        type="button"
        data-control-action=""
        :class="actionClass"
        :disabled="disabled"
        :aria-label="toggleLabel"
        :aria-pressed="revealed"
        @click="revealed = !revealed"
      >
        <Icon :icon="revealed ? EyeOff : Eye" :size="15" />
      </button>
    </template>
  </Input>
</template>
