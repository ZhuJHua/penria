<script lang="ts">
import { cn, tv } from "./tv";

const confirmDialogStyles = tv({
  slots: {
    overlay: [
      "fixed inset-0 z-(--z-dialog) bg-scrim backdrop-blur-[1px]",
      "data-[state=open]:animate-backdrop-in data-[state=closed]:animate-backdrop-out",
    ],
    content: [
      "fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-(--z-dialog)",
      "flex flex-col overflow-hidden bg-paper text-ink border border-hairline rounded-panel shadow-popover outline-none",
      "w-[min(560px,calc(100%-24px))] sm:w-[min(560px,calc(100%-40px))] max-h-[min(86dvh,720px)]",
      "data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out",
    ],
    header: "flex flex-none items-center justify-between gap-2 pt-5 px-4 md:px-6 pb-2",
    title:
      "min-w-0 [overflow-wrap:anywhere] font-serif text-[26px] leading-[1.4] font-reading-semibold text-ink",
    close: "shrink-0",
    body: "min-w-0 min-h-0 flex-1 overflow-y-auto overscroll-contain pt-1 px-4 md:px-6 pb-6",
    stack: "grid gap-4 content-start",
    actions: "flex flex-wrap items-center gap-2 min-w-0",
  },
});
</script>

<script setup lang="ts">
import { X } from "@lucide/vue";
import { storeToRefs } from "pinia";
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from "reka-ui";
import { type ComponentPublicInstance, computed, ref, watch } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import Button, { buttonVariants } from "./Button.vue";
import type { DialogFeedback, FocusReturnTarget } from "./Dialog.vue";
import FeedbackNote from "./FeedbackNote.vue";
import { resolveControlElement, type UiClassValue } from "./field-utils";
import Icon from "./Icon.vue";

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    message: string;
    feedback?: DialogFeedback | null;
    destructive?: boolean;
    confirmLabel?: string;
    cancelLabel?: string;
    busy?: boolean;
    dismissible?: boolean;
    returnFocusTo?: FocusReturnTarget;
    class?: UiClassValue;
  }>(),
  {
    destructive: false,
    busy: false,
    dismissible: undefined,
  },
);

const emit = defineEmits<{
  close: [];
  confirm: [];
}>();

const { locale } = storeToRefs(useSiteStore());
const styles = confirmDialogStyles();
const contentRef = ref<ComponentPublicInstance | HTMLElement | null>(null);
const triggerEl = ref<HTMLElement | null>(null);
let suppressNextClose = false;

const canDismiss = computed(() => props.dismissible ?? !props.busy);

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

function handleOpenChange(nextOpen: boolean) {
  if (suppressNextClose) {
    suppressNextClose = false;
    return;
  }
  if (!nextOpen && canDismiss.value) {
    emit("close");
  }
}

function handleConfirmCapture() {
  suppressNextClose = true;
  queueMicrotask(() => {
    suppressNextClose = false;
  });
}

function handleConfirm() {
  if (props.busy) return;
  emit("confirm");
}

function handleEscapeKeyDown(event: KeyboardEvent) {
  if (!canDismiss.value) {
    event.preventDefault();
  }
}

function handleOverlayClick() {
  if (canDismiss.value) {
    emit("close");
  }
}

function handleOpenAutoFocus(event: Event) {
  const content = resolveControlElement(contentRef.value);
  const cancelBtn = content?.querySelector<HTMLElement>("[data-confirm-cancel]");
  if (cancelBtn) {
    event.preventDefault();
    cancelBtn.focus({ preventScroll: true });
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
  <AlertDialogRoot :open="props.open" @update:open="handleOpenChange">
    <AlertDialogPortal>
      <AlertDialogOverlay
        data-dialog-backdrop=""
        :class="styles.overlay()"
        @click="handleOverlayClick"
      />
      <AlertDialogContent
        ref="contentRef"
        data-dialog-surface=""
        :class="cn(styles.content(), props.class)"
        @open-auto-focus="handleOpenAutoFocus"
        @close-auto-focus="handleCloseAutoFocus"
        @escape-key-down="handleEscapeKeyDown"
      >
        <div :class="styles.header()">
          <AlertDialogTitle :class="styles.title()">
            {{ props.title }}
          </AlertDialogTitle>
          <button
            type="button"
            :class="styles.close({ class: buttonVariants({ variant: 'icon' }) })"
            data-dialog-close=""
            :aria-label="t(locale, 'close')"
            :disabled="!canDismiss"
            @click="canDismiss && emit('close')"
          >
            <Icon :icon="X" :size="16" />
          </button>
        </div>

        <div data-dialog-body="" :class="styles.body()">
          <div :class="styles.stack()">
            <AlertDialogDescription as-child>
              <FeedbackNote :tone="props.destructive ? 'error' : 'info'">
                {{ props.message }}
              </FeedbackNote>
            </AlertDialogDescription>
            <FeedbackNote
              v-if="props.feedback"
              :tone="props.feedback.tone"
              :role="props.feedback.tone === 'error' ? 'alert' : 'status'"
            >
              {{ props.feedback.message }}
            </FeedbackNote>
            <div :class="styles.actions()">
              <AlertDialogCancel as-child>
                <Button data-confirm-cancel="" :disabled="props.busy">
                  {{ props.cancelLabel ?? t(locale, "cancel") }}
                </Button>
              </AlertDialogCancel>
              <AlertDialogAction as-child>
                <Button
                  data-confirm-action=""
                  variant="primary"
                  :tone="props.destructive ? 'error' : undefined"
                  :disabled="props.busy"
                  @click.capture="handleConfirmCapture"
                  @click="handleConfirm"
                >
                  {{ props.confirmLabel ?? t(locale, "confirm") }}
                </Button>
              </AlertDialogAction>
            </div>
          </div>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
