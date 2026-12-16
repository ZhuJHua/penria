<script setup lang="ts">
import { cva } from "class-variance-authority";
import { useAdminLocale } from "~/composables/useAdminLocale";
import SemanticIcon from "./SemanticIcon.vue";

const toastVariants = cva(
  [
    "toast fixed z-[24] bottom-6 end-[var(--gutter)] max-w-[calc(100%-2*var(--gutter))]",
    "text-[14px] wrap-anywhere",
    "animate-[ink-toast-in_var(--ink-page)_var(--ink-ease)_both]",
    "data-[motion-leaving]:animate-[ink-toast-out_var(--ink-fast)_var(--ink-exit)_both]",
    "data-[motion-leaving]:pointer-events-none motion-reduce:animate-none",
  ],
  {
    variants: {
      toned: {
        false: "bg-ink text-paper px-3.5 py-[9px]",
        true: "flex items-start gap-1.5 px-3 py-2 border border-feedback-line bg-feedback-bg text-feedback-text",
      },
    },
    defaultVariants: {
      toned: false,
    },
  },
);

const { toastItem } = useAdminLocale();
</script>

<template>
  <div
    v-if="toastItem"
    :key="toastItem.id"
    :class="toastVariants({ toned: Boolean(toastItem.tone) })"
    role="status"
    aria-live="polite"
    :data-tone="toastItem.tone"
    :data-motion-leaving="toastItem.leaving ? '' : undefined"
  >
    <SemanticIcon v-if="toastItem.tone" :tone="toastItem.tone" class="mt-[0.2em]" />
    <span>{{ toastItem.message }}</span>
  </div>
</template>
