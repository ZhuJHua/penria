<script setup lang="ts">
import { Search, X } from "@lucide/vue";
import { ref } from "vue";
import { useUiLabel } from "../config";
import { type ControlHandle, controlHandle, type InputProps } from "../field";
import { cn, controlStyles } from "../tv";
import Icon from "./Icon.vue";
import Input from "./Input.vue";

defineOptions({ inheritAttrs: false });

const { invalid = undefined, class: className, ...inputProps } = defineProps<InputProps>();

const emit = defineEmits<{ clear: [] }>();

const model = defineModel<string>({ default: "" });
const inputRef = ref<ControlHandle<HTMLInputElement> | null>(null);
const actionClass = controlStyles().action();

defineExpose(controlHandle(() => inputRef.value?.element ?? null));

const clearLabel = useUiLabel("clearSearch");

function handleClear() {
  model.value = "";
  emit("clear");
  inputRef.value?.focus();
}
</script>

<template>
  <Input
    ref="inputRef"
    v-bind="{ ...$attrs, ...inputProps }"
    v-model="model"
    :invalid="invalid"
    :class="
      cn(
        'has-[[data-control-action]]:pe-1 [&_input::-webkit-search-cancel-button]:appearance-none [&_input::-webkit-search-decoration]:appearance-none',
        className,
      )
    "
    type="search"
  >
    <template #prefix>
      <Icon :icon="Search" :size="15" />
    </template>
    <template #suffix="{ disabled }">
      <button
        v-if="model && !disabled && !inputProps.readonly"
        type="button"
        data-control-action=""
        :class="actionClass"
        :aria-label="clearLabel"
        @click="handleClear"
      >
        <Icon :icon="X" :size="15" />
      </button>
    </template>
  </Input>
</template>
