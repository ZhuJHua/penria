<script setup lang="ts">
import { cva } from "class-variance-authority";
import type { ClassValue } from "clsx";
import { X } from "lucide-vue-next";
import { storeToRefs } from "pinia";
import { nextTick, onBeforeUnmount, ref, useId, watch } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import { prefersReducedMotion } from "~/utils/format";
import { buttonVariants } from "./Button.vue";
import FeedbackNote from "./FeedbackNote.vue";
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

const dialogVariants = cva(
  "dialog flex flex-col overflow-hidden p-0 bg-paper text-ink border-hairline max-w-none",
  {
    variants: {
      variant: {
        dialog:
          "border m-auto rounded-[3px] w-[min(560px,calc(100%-24px))] sm:w-[min(560px,calc(100%-40px))] max-h-[min(86dvh,720px)]",
        drawer: "border-0 border-s m-0 ms-auto h-dvh max-h-dvh w-[min(440px,100%)] rounded-none",
      },
    },
    defaultVariants: {
      variant: "dialog",
    },
  },
);

export interface DialogFeedback {
  tone: "error" | "info" | "success";
  message: string;
}

export type FocusReturnTarget = HTMLElement | null | (() => HTMLElement | null);

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    id?: string;
    variant?: "dialog" | "drawer";
    size?: "default" | "wide";
    feedback?: DialogFeedback | null;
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

const { locale } = storeToRefs(useSiteStore());
const rendered = ref(props.open);
const dialogRef = ref<HTMLDialogElement | null>(null);
const bodyRef = ref<HTMLDivElement | null>(null);
const triggerEl = ref<HTMLElement | null>(null);
const generatedId = useId();
const titleId = `${props.id ?? generatedId}-title`;

watch(
  [dialogRef, () => props.open],
  async ([dialog, isOpen], _, onCleanup) => {
    if (!dialog) return;

    if (isOpen) {
      rendered.value = true;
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
      if (prefersReducedMotion()) {
        rendered.value = false;
      } else {
        const timeout = setTimeout(() => {
          rendered.value = false;
        }, 200);
        onCleanup(() => clearTimeout(timeout));
      }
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

function handleTransitionEnd(event: TransitionEvent) {
  if (!props.open && event.target === dialogRef.value && event.propertyName === "opacity") {
    rendered.value = false;
  }
}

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
    :class="
      cn(
        dialogVariants({ variant: props.variant }),
        props.variant === 'dialog' && props.size === 'wide' && 'sm:w-[min(740px,calc(100%-40px))]',
        props.class,
      )
    "
    @transitionend="handleTransitionEnd"
    @pointerdown="handlePointerDown"
    @cancel="handleCancel"
  >
    <template v-if="props.open || rendered">
      <div
        class="flex flex-none items-center justify-between gap-2 pt-5 px-4 md:px-6 pb-2"
        :class="props.variant === 'drawer' && 'pe-[max(24px,env(safe-area-inset-right))]'"
      >
        <h2
          :id="titleId"
          class="min-w-0 [overflow-wrap:anywhere] font-serif text-[26px] leading-[1.4] font-reading-semibold text-ink"
        >
          {{ props.title }}
        </h2>
        <button
          type="button"
          class="shrink-0"
          :class="buttonVariants({ variant: 'icon' })"
          data-dialog-close=""
          :aria-label="t(locale, 'close')"
          :disabled="!props.dismissible"
          @click="props.dismissible && emit('close')"
        >
          <Icon :icon="X" :size="16" />
        </button>
      </div>
      <div
        ref="bodyRef"
        data-dialog-body=""
        class="min-w-0 min-h-0 flex-1 overflow-y-auto overscroll-contain pt-1 px-4 md:px-6 pb-6"
        :class="
          props.variant === 'drawer' &&
          'pe-[max(24px,env(safe-area-inset-right))] pb-[calc(24px+env(safe-area-inset-bottom))]'
        "
      >
        <FeedbackNote
          v-if="props.feedback"
          class="mb-3"
          :tone="props.feedback.tone"
          :role="props.feedback.tone === 'error' ? 'alert' : 'status'"
        >
          {{ props.feedback.message }}
        </FeedbackNote>
        <slot />
      </div>
    </template>
  </dialog>
</template>
