<script lang="ts">
import { cn, tv, type VariantProps } from "../tv";

export const buttonVariants = tv({
  base: [
    "relative inline-flex items-center justify-center font-sans text-control tracking-[0.02em] no-underline cursor-pointer",
    "transition-[scale,color,background-color,border-color] duration-fast ease-ink",
    "disabled:cursor-default",
  ],
  variants: {
    variant: {
      default: [
        "gap-[7px] min-h-touch md:min-h-button pointer-coarse:min-h-touch px-3 py-1.5",
        "border border-hairline rounded-control bg-paper text-ink font-ui-medium leading-[1.55]",
        "hover:not-disabled:bg-inset motion-safe:active:not-disabled:scale-[0.985]",
        "disabled:text-metadata disabled:bg-inset disabled:border-hairline",
      ],
      primary: [
        "gap-[7px] min-h-touch md:min-h-button pointer-coarse:min-h-touch px-3 py-1.5",
        "border border-ink rounded-control bg-ink text-paper font-ui-semibold leading-[1.55]",
        "hover:not-disabled:bg-secondary hover:not-disabled:text-paper hover:not-disabled:border-secondary",
        "motion-safe:active:not-disabled:scale-[0.985]",
        "disabled:not-data-[busy]:text-metadata disabled:not-data-[busy]:bg-inset disabled:not-data-[busy]:border-hairline",
        "data-[busy]:opacity-80",
      ],
      quiet: [
        "gap-1.5 min-h-quiet pointer-coarse:min-h-touch p-0 border-0 bg-transparent text-secondary font-ui-medium leading-[1.5]",
        "hover:not-disabled:text-ink hover:not-disabled:underline",
        "aria-[current]:text-ink aria-[current]:font-ui-semibold aria-[current]:shadow-[inset_0_-1.5px_var(--ink)]",
        "disabled:text-metadata disabled:opacity-65 disabled:no-underline",
      ],
      icon: [
        "gap-1.5 min-w-10 min-h-10 md:min-w-0 md:w-8 md:min-h-button pointer-coarse:min-w-touch pointer-coarse:min-h-touch",
        "p-0 border-0 rounded-control bg-transparent text-secondary font-ui-medium leading-[1.5] [&>svg]:size-4",
        "hover:not-disabled:bg-inset hover:not-disabled:text-ink hover:not-disabled:no-underline",
        "motion-safe:active:not-disabled:scale-[0.985]",
        "disabled:text-metadata disabled:opacity-65",
      ],
    },
    tone: {
      default: "",
      error: "",
    },
  },
  compoundVariants: [
    {
      variant: "default",
      tone: "error",
      class:
        "border-danger-edge text-danger hover:not-disabled:text-danger hover:not-disabled:bg-danger-bg hover:not-disabled:border-danger-edge",
    },
    {
      variant: "primary",
      tone: "error",
      class:
        "text-danger bg-danger-bg border-danger-edge hover:not-disabled:text-paper hover:not-disabled:bg-danger hover:not-disabled:border-danger",
    },
    {
      variant: "quiet",
      tone: "error",
      class: "text-danger hover:not-disabled:text-danger",
    },
    {
      variant: "icon",
      tone: "error",
      class: "text-danger hover:not-disabled:text-danger hover:not-disabled:bg-danger-bg",
    },
  ],
  defaultVariants: {
    variant: "default",
    tone: "default",
  },
});

export type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;

const buttonContentStyles = tv({
  slots: {
    /** No box of its own, so the button's own layout classes apply to the slot content. */
    inner: "contents",
    spinner: "pointer-events-none absolute inset-0 grid place-items-center",
  },
  variants: {
    icon: {
      true: {
        inner: "[&>svg]:size-4",
      },
    },
    busy: {
      true: {
        inner: "text-transparent",
      },
    },
  },
});
</script>

<script setup lang="ts">
import { LoaderCircle } from "@lucide/vue";
import { type AsTag, Primitive } from "reka-ui";
import { type Component, computed } from "vue";
import type { UiClassValue } from "../field";
import Icon from "./Icon.vue";

const props = withDefaults(
  defineProps<{
    as?: AsTag | Component;
    variant?: ButtonVariant;
    tone?: "error";
    type?: "button" | "submit" | "reset";
    disabled?: boolean;
    busy?: boolean;
    class?: UiClassValue;
  }>(),
  {
    as: "button",
    variant: "default",
    type: "button",
    disabled: false,
    busy: false,
  },
);

const isNativeButton = computed(() => props.as === "button");
const isInert = computed(() => props.disabled || props.busy);

/** Links and custom elements have no native disabled state, so stop the click before any listener. */
function blockWhenInert(event: Event) {
  if (isNativeButton.value || !isInert.value) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}
const contentStyles = computed(() =>
  buttonContentStyles({ icon: props.variant === "icon", busy: props.busy }),
);
</script>

<template>
  <Primitive
    :as="props.as"
    :type="isNativeButton ? props.type : undefined"
    :disabled="isNativeButton ? isInert : undefined"
    :aria-disabled="!isNativeButton && isInert ? 'true' : undefined"
    :aria-busy="props.busy ? 'true' : undefined"
    :data-tone="props.tone"
    :data-busy="props.busy ? '' : undefined"
    :class="
      cn(buttonVariants({ variant: props.variant, tone: props.tone ?? 'default' }), props.class)
    "
    @click.capture="blockWhenInert"
    @auxclick.capture="blockWhenInert"
  >
    <span :class="contentStyles.inner()">
      <slot />
    </span>
    <span v-if="props.busy" :class="contentStyles.spinner()" aria-hidden="true">
      <Icon :icon="LoaderCircle" :size="14" class="animate-spin motion-reduce:animate-none" />
    </span>
  </Primitive>
</template>
