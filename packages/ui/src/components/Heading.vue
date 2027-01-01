<script lang="ts">
import { cn, tv, type VariantProps } from "../tv";

const headingVariants = tv({
  base: "font-serif font-reading-semibold wrap-anywhere text-ink focus:outline-none",
  variants: {
    size: {
      page: [
        "text-heading-page leading-[1.3] md:leading-[1.25] tracking-normal",
        "[&:lang(en)]:text-heading-page-latin [&:lang(en)]:tracking-[-0.02em]",
      ],
      lg: "text-heading-md leading-[1.35] md:text-heading-lg md:leading-[1.3] tracking-[-0.015em]",
      md: "text-heading-md leading-[1.4]",
      sm: "text-heading-sm leading-[1.4]",
      xs: "font-sans font-ui-semibold text-body leading-[1.4]",
      label: "font-sans font-ui-medium text-micro leading-[1.4] tracking-[0.04em] text-metadata",
    },
  },
});

export type HeadingSize = NonNullable<VariantProps<typeof headingVariants>["size"]>;

const DEFAULT_SIZE = { 1: "page", 2: "md", 3: "sm", 4: "xs" } as const;
</script>

<script setup lang="ts">
import { ref } from "vue";
import { controlHandle, type UiClassValue } from "../field";

/** `level` sets the document outline; `size` sets the look and defaults from the level. */
const props = defineProps<{
  level: 1 | 2 | 3 | 4;
  size?: HeadingSize;
  class?: UiClassValue;
}>();

const rootRef = ref<HTMLHeadingElement | null>(null);

defineExpose(controlHandle(() => rootRef.value));
</script>

<template>
  <component
    :is="`h${props.level}`"
    ref="rootRef"
    :class="cn(headingVariants({ size: props.size ?? DEFAULT_SIZE[props.level] }), props.class)"
  >
    <slot />
  </component>
</template>
