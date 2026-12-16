<script setup lang="ts">
import { cva } from "class-variance-authority";
import type { ClassValue } from "clsx";
import { X } from "lucide-vue-next";
import { nextTick, onBeforeUnmount, ref, useId, watch } from "vue";
import { t } from "#shared/i18n";
import { useSiteState } from "~/composables/useSiteState";
import { buttonVariants } from "./Button.vue";
import Icon from "./Icon.vue";
import { cn } from "./utils";

const FOCUSABLE_SELECTOR = [
  'input:not([type="hidden"]):not(:disabled)',
  "textarea:not(:disabled)",
  "select:not(:disabled)",
  "button:not(:disabled)",
  "a[href]",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

const dialogVariants = cva("dialog p-0 bg-paper text-ink border border-hairline max-w-none", {
  variants: {
    variant: {
      dialog:
        "m-auto rounded-[3px] w-[min(560px,calc(100%-24px))] sm:w-[min(560px,calc(100%-40px))] max-h-[min(86dvh,720px)]",
      drawer: "m-0 ms-auto h-dvh max-h-dvh w-[min(440px,100%)] rounded-none",
    },
  },
  defaultVariants: {
    variant: "dialog",
  },
});

const dialogInnerVariants = cva("min-w-0", {
  variants: {
    variant: {
      dialog: "pt-5 px-4 pb-6 md:px-6",
      drawer:
        "pt-5 ps-4 md:ps-6 pe-[max(24px,env(safe-area-inset-right))] pb-[calc(24px+env(safe-area-inset-bottom))]",
    },
  },
  defaultVariants: {
    variant: "dialog",
  },
});

export type FocusReturnTarget = HTMLElement | null | (() => HTMLElement | null);

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    id?: string;
    variant?: "dialog" | "drawer";
    initialFocusSelector?: string;
    dismissible?: boolean;
    returnFocusTo?: FocusReturnTarget;
    class?: ClassValue;
  }>(),
  {
    variant: "dialog",
    dismissible: true,
  },
);

const emit = defineEmits<{
  close: [];
}>();

const { locale } = useSiteState();
const dialogRef = ref<HTMLDialogElement | null>(null);
const bodyRef = ref<HTMLDivElement | null>(null);
const triggerEl = ref<HTMLElement | null>(null);
const generatedId = useId();
const titleId = `${props.id ?? generatedId}-title`;

watch(
  [dialogRef, () => props.open],
  async ([dialog, isOpen]) => {
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        triggerEl.value =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        dialog.showModal();
        await nextTick();
        const target =
          (props.initialFocusSelector
            ? dialog.querySelector<HTMLElement>(props.initialFocusSelector)
            : null) ??
          bodyRef.value?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ??
          dialog.querySelector<HTMLElement>("[data-dialog-close]");
        target?.focus({ preventScroll: true });
      }
    } else if (dialog.open) {
      dialog.close();
      const customTarget =
        typeof props.returnFocusTo === "function" ? props.returnFocusTo() : props.returnFocusTo;
      const prev = triggerEl.value;
      triggerEl.value = null;
      if (customTarget?.isConnected) {
        customTarget.focus({ preventScroll: true });
      } else if (prev?.isConnected) {
        prev.focus({ preventScroll: true });
      }
    }
  },
  { flush: "post", immediate: true },
);

onBeforeUnmount(() => {
  if (dialogRef.value?.open) dialogRef.value.close();
});

function handlePointerDown(event: PointerEvent) {
  if (!props.dismissible) return;
  const dialog = dialogRef.value;
  if (!dialog || event.target !== dialog) return;
  const rect = dialog.getBoundingClientRect();
  const outside =
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom;
  if (outside) emit("close");
}

function handleCancel(event: Event) {
  event.preventDefault();
  if (props.dismissible) emit("close");
}
</script>

<template>
  <dialog
    ref="dialogRef"
    :id="props.id"
    :aria-labelledby="titleId"
    :class="cn(dialogVariants({ variant: props.variant }), props.class)"
    @pointerdown="handlePointerDown"
    @cancel="handleCancel"
  >
    <div v-if="props.open" :class="dialogInnerVariants({ variant: props.variant })">
      <div class="flex items-center justify-between gap-2 mb-3">
        <h2
          :id="titleId"
          class="font-serif text-[26px] leading-[1.4] font-reading-semibold text-ink"
        >
          {{ props.title }}
        </h2>
        <button
          type="button"
          :class="buttonVariants({ variant: 'icon' })"
          data-dialog-close=""
          :aria-label="t(locale, 'close')"
          :disabled="!props.dismissible"
          @click="props.dismissible && emit('close')"
        >
          <Icon :icon="X" :size="16" />
        </button>
      </div>
      <div ref="bodyRef" data-dialog-body="">
        <slot />
      </div>
    </div>
  </dialog>
</template>
