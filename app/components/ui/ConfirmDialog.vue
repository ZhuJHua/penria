<script setup lang="ts">
import { X } from "@lucide/vue";
import { storeToRefs } from "pinia";
import {
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from "reka-ui";
import { type ComponentPublicInstance, computed, ref } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import Button, { buttonVariants } from "./Button.vue";
import {
  type DialogFeedback,
  dialogStyles,
  type FocusReturnTarget,
  useDialogReturnFocus,
} from "./dialog-shared";
import FeedbackNote from "./FeedbackNote.vue";
import { resolveControlElement, type UiClassValue } from "./field-utils";
import Icon from "./Icon.vue";
import { cn } from "./tv";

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
const styles = dialogStyles({ variant: "dialog", size: "default" });
const contentRef = ref<ComponentPublicInstance | HTMLElement | null>(null);

const canDismiss = computed(() => props.dismissible ?? !props.busy);
const { handleCloseAutoFocus } = useDialogReturnFocus(
  () => props.open,
  () => props.returnFocusTo,
);

function handleOpenChange(nextOpen: boolean) {
  if (!nextOpen && canDismiss.value) {
    emit("close");
  }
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
          <div class="grid gap-4 content-start">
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
            <div class="flex flex-wrap items-center gap-2 min-w-0">
              <AlertDialogCancel as-child>
                <Button data-confirm-cancel="" :disabled="props.busy">
                  {{ props.cancelLabel ?? t(locale, "cancel") }}
                </Button>
              </AlertDialogCancel>
              <Button
                data-confirm-action=""
                variant="primary"
                :tone="props.destructive ? 'error' : undefined"
                :disabled="props.busy"
                @click="handleConfirm"
              >
                {{ props.confirmLabel ?? t(locale, "confirm") }}
              </Button>
            </div>
          </div>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
