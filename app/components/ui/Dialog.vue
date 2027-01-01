<script lang="ts">
import { cn, tv } from "./tv";

export interface DialogFeedback {
  tone: "error" | "info" | "success";
  message: string;
}

export type FocusReturnTarget = HTMLElement | null | (() => HTMLElement | null);

export const dialogStyles = tv({
  slots: {
    overlay: [
      "fixed inset-0 z-(--z-dialog) bg-scrim backdrop-blur-[1px]",
      "data-[state=open]:animate-backdrop-in data-[state=closed]:animate-backdrop-out",
    ],
    content: [
      "fixed z-(--z-dialog) flex flex-col overflow-hidden bg-paper text-ink border-hairline shadow-popover outline-none",
    ],
    header: "flex flex-none items-center justify-between gap-2 pt-5 px-4 md:px-6 pb-2",
    title:
      "min-w-0 [overflow-wrap:anywhere] font-serif text-[26px] leading-[1.4] font-reading-semibold text-ink",
    close: "shrink-0",
    body: "min-w-0 min-h-0 flex-1 overflow-y-auto overscroll-contain pt-1 px-4 md:px-6 pb-6",
  },
  variants: {
    variant: {
      dialog: {
        content: [
          "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
          "w-[min(560px,calc(100%-24px))] max-h-[min(86dvh,720px)] border rounded-panel",
          "data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out",
        ],
      },
      drawer: {
        content: [
          "inset-y-0 end-0 ms-auto h-dvh max-h-dvh w-[min(440px,88vw)]",
          "border-0 border-s rounded-none",
          "data-[state=open]:animate-drawer-in data-[state=closed]:animate-drawer-out",
          "rtl:data-[state=open]:animate-drawer-in-rtl rtl:data-[state=closed]:animate-drawer-out-rtl",
        ],
        header: "pe-[max(24px,env(safe-area-inset-right))]",
        body: "pe-[max(24px,env(safe-area-inset-right))] pb-[calc(24px+env(safe-area-inset-bottom))]",
      },
    },
    size: {
      default: {},
      wide: {},
    },
  },
  compoundVariants: [
    {
      variant: "dialog",
      size: "default",
      class: {
        content: "sm:w-[min(560px,calc(100%-40px))]",
      },
    },
    {
      variant: "dialog",
      size: "wide",
      class: {
        content: "sm:w-[min(920px,calc(100%-40px))]",
      },
    },
  ],
  defaultVariants: {
    variant: "dialog",
    size: "default",
  },
});
</script>

<script setup lang="ts">
import { X } from "@lucide/vue";
import { storeToRefs } from "pinia";
import {
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from "reka-ui";
import { type ComponentPublicInstance, computed, ref, watch } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import { buttonVariants } from "./Button.vue";
import FeedbackNote from "./FeedbackNote.vue";
import { resolveControlElement, type UiClassValue } from "./field-utils";
import Icon from "./Icon.vue";

const FOCUSABLE_SELECTOR = [
  'input:not([type="hidden"]):not(:disabled)',
  "textarea:not(:disabled)",
  "select:not(:disabled)",
  "button:not(:disabled)",
  "a[href]",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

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
    class?: UiClassValue;
  }>(),
  {
    variant: "dialog",
    size: "default",
    dismissible: true,
  },
);

const emit = defineEmits<{
  close: [];
}>();

const { locale } = storeToRefs(useSiteStore());
const contentRef = ref<ComponentPublicInstance | HTMLElement | null>(null);
const bodyRef = ref<HTMLDivElement | null>(null);
const triggerEl = ref<HTMLElement | null>(null);

const styles = computed(() => dialogStyles({ variant: props.variant, size: props.size }));

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen && typeof document !== "undefined") {
      triggerEl.value =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
  },
  { immediate: true, flush: "sync" },
);

function isToastTarget(event: Event): boolean {
  const detail = "detail" in event ? (event as CustomEvent).detail : undefined;
  const originalTarget = detail?.originalEvent?.target ?? event.target;
  return (
    originalTarget instanceof Element && Boolean(originalTarget.closest("[data-toast-viewport]"))
  );
}

function hasHigherDismissableLayer(): boolean {
  const content = resolveControlElement(contentRef.value);
  if (!content || typeof document === "undefined") return false;
  const layers = [...document.querySelectorAll<HTMLElement>("[data-dismissable-layer]")];
  const selfIndex = layers.indexOf(content);
  return (
    selfIndex !== -1 && layers.slice(selfIndex + 1).some((el) => el.dataset.state !== "closed")
  );
}

function handleOpenChange(nextOpen: boolean) {
  if (!nextOpen && props.dismissible) {
    emit("close");
  }
}

function handleEscapeKeyDown(event: KeyboardEvent) {
  if (!props.dismissible) {
    event.preventDefault();
  }
}

function handleOutsideInteract(event: Event) {
  if (!props.dismissible || isToastTarget(event) || hasHigherDismissableLayer()) {
    event.preventDefault();
  }
}

function handleOpenAutoFocus(event: Event) {
  const content = resolveControlElement(contentRef.value);
  if (!content) return;
  const target =
    (props.initialFocusSelector
      ? content.querySelector<HTMLElement>(props.initialFocusSelector)
      : null) ??
    bodyRef.value?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ??
    content.querySelector<HTMLElement>("[data-dialog-close]");
  if (target) {
    event.preventDefault();
    target.focus({ preventScroll: true });
  }
}

function handleCloseAutoFocus(event: Event) {
  const customTarget =
    typeof props.returnFocusTo === "function" ? props.returnFocusTo() : props.returnFocusTo;
  const prev = triggerEl.value;
  triggerEl.value = null;
  if (customTarget?.isConnected) {
    event.preventDefault();
    customTarget.focus({ preventScroll: true });
  } else if (prev?.isConnected) {
    event.preventDefault();
    prev.focus({ preventScroll: true });
  }
}
</script>

<template>
  <DialogRoot :open="props.open" @update:open="handleOpenChange">
    <DialogPortal>
      <DialogOverlay data-dialog-backdrop="" :class="styles.overlay()" />
      <DialogContent
        ref="contentRef"
        :id="props.id"
        :data-variant="props.variant"
        data-dialog-surface=""
        :aria-describedby="undefined"
        :class="cn(styles.content(), props.class)"
        @open-auto-focus="handleOpenAutoFocus"
        @close-auto-focus="handleCloseAutoFocus"
        @escape-key-down="handleEscapeKeyDown"
        @pointer-down-outside="handleOutsideInteract"
        @interact-outside="handleOutsideInteract"
        @focus-outside="handleOutsideInteract"
      >
        <div :class="styles.header()">
          <DialogTitle :class="styles.title()">
            {{ props.title }}
          </DialogTitle>
          <DialogClose as-child>
            <button
              type="button"
              :class="styles.close({ class: buttonVariants({ variant: 'icon' }) })"
              data-dialog-close=""
              :aria-label="t(locale, 'close')"
              :disabled="!props.dismissible"
            >
              <Icon :icon="X" :size="16" />
            </button>
          </DialogClose>
        </div>

        <div ref="bodyRef" data-dialog-body="" :class="styles.body()">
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
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
