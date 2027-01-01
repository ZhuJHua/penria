<script lang="ts">
import { cn, controlStyles, tv } from "../tv";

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
import { nextTick, onMounted, ref, watch } from "vue";
import { controlHandle, type TextControlProps, useTextControl } from "../field";

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<
    TextControlProps & {
      autosize?: boolean;
      rows?: number;
    }
  >(),
  { invalid: undefined },
);

const model = defineModel<string>({ default: "" });
const control = useTextControl(props);
const textareaRef = ref<HTMLTextAreaElement | null>(null);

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

onMounted(syncHeight);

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

defineExpose(controlHandle(() => textareaRef.value));
</script>

<template>
  <textarea
    ref="textareaRef"
    v-model="model"
    v-bind="control"
    data-control=""
    :rows="props.rows"
    :data-invalid="control['aria-invalid'] ? '' : undefined"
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
