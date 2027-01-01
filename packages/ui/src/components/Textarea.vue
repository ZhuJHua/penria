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
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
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

watch(model, syncHeight, { flush: "post" });

// Lines also rewrap when the width changes or a web font arrives.
let resizeObserver: ResizeObserver | null = null;

onMounted(() => {
  if (!props.autosize || !textareaRef.value) return;
  resizeObserver = new ResizeObserver(syncHeight);
  resizeObserver.observe(textareaRef.value);
  void document.fonts?.ready.then(syncHeight);
});

onBeforeUnmount(() => resizeObserver?.disconnect());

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
  />
</template>
