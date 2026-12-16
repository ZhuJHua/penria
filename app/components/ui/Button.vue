<script lang="ts">
import { cva } from "class-variance-authority";

export type ButtonVariant = "default" | "primary" | "quiet" | "icon";

export const buttonVariants = cva(
  [
    "inline-flex items-center justify-center font-sans text-[14px] tracking-[0.02em] no-underline",
    "transition-[scale,color,background-color,border-color] duration-150 ease-ink",
    "cursor-pointer disabled:cursor-default",
  ],
  {
    variants: {
      variant: {
        default: [
          "gap-[7px] min-h-11 md:min-h-9 px-3 py-1.5 rounded-[2px]",
          "border border-hairline bg-paper text-ink font-ui-medium leading-[1.55]",
          "hover:not-disabled:bg-inset",
          "motion-safe:active:not-disabled:scale-[0.985]",
          "disabled:text-metadata disabled:bg-inset disabled:border-hairline",
        ],
        primary: [
          "gap-[7px] min-h-11 md:min-h-9 px-3 py-1.5 rounded-[2px]",
          "border border-ink bg-ink text-paper font-ui-semibold leading-[1.55]",
          "hover:not-disabled:bg-secondary hover:not-disabled:text-paper hover:not-disabled:border-secondary",
          "motion-safe:active:not-disabled:scale-[0.985]",
          "disabled:text-metadata disabled:bg-inset disabled:border-hairline",
        ],
        quiet: [
          "gap-1.5 min-h-[34px] p-0 border-0 bg-transparent text-secondary font-ui-medium leading-[1.5]",
          "hover:not-disabled:text-ink hover:not-disabled:underline",
          "aria-[current]:text-ink aria-[current]:font-ui-semibold aria-[current]:shadow-[inset_0_-1.5px_var(--ink)]",
          "disabled:text-metadata disabled:opacity-65 disabled:no-underline",
        ],
        icon: [
          "gap-1.5 min-w-10 min-h-10 md:min-w-0 md:w-8 md:min-h-9 p-0 border-0 rounded-[2px]",
          "bg-transparent text-secondary font-ui-medium leading-[1.5] [&>svg]:size-4",
          "hover:not-disabled:bg-inset hover:not-disabled:text-ink hover:not-disabled:no-underline",
          "motion-safe:active:not-disabled:scale-[0.985]",
          "disabled:text-metadata disabled:opacity-65",
        ],
      },
      tone: {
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
          "text-danger bg-danger-bg border-danger-edge hover:not-disabled:text-danger hover:not-disabled:bg-danger-bg hover:not-disabled:border-danger-edge",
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
    },
  },
);
</script>

<script setup lang="ts">
import type { ClassValue } from "clsx";
import { cn } from "./utils";

const props = withDefaults(
  defineProps<{
    variant?: ButtonVariant;
    tone?: "error";
    type?: "button" | "submit" | "reset";
    class?: ClassValue;
  }>(),
  {
    variant: "default",
    type: "button",
  },
);
</script>

<template>
  <button
    :type="props.type"
    :data-tone="props.tone"
    :class="cn(buttonVariants({ variant: props.variant, tone: props.tone }), props.class)"
  >
    <slot />
  </button>
</template>
