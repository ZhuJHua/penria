<script setup lang="ts">
import { X } from "@lucide/vue";
import {
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from "reka-ui";
import { type ComponentPublicInstance, ref } from "vue";
import { useUiLabel } from "../config";
import {
  type DialogFeedback,
  dialogStyles,
  type FocusReturnTarget,
  useDialogReturnFocus,
} from "../dialog";
import { resolveControlElement, type UiClassValue } from "../field";
import { cn } from "../tv";
import Button from "./Button.vue";
import FeedbackNote from "./FeedbackNote.vue";
import Icon from "./Icon.vue";
import IconButton from "./IconButton.vue";

const props = defineProps<{
  /** Fully controlled: use v-model:open, or `:open` with `@close` when it derives from other state. */
  open: boolean;
  title: string;
  message: string;
  feedback?: DialogFeedback | null;
  destructive?: boolean;
  confirmLabel?: string;
  busy?: boolean;
  returnFocusTo?: FocusReturnTarget;
  class?: UiClassValue;
}>();

const emit = defineEmits<{
  "update:open": [open: boolean];
  close: [];
  confirm: [];
}>();

const closeLabel = useUiLabel("close");
const cancelLabel = useUiLabel("cancel");
const confirmText = useUiLabel("confirm", () => props.confirmLabel);
const styles = dialogStyles({ variant: "dialog", size: "default" });
const contentRef = ref<ComponentPublicInstance | HTMLElement | null>(null);

const { handleCloseAutoFocus } = useDialogReturnFocus(
  () => props.open,
  () => props.returnFocusTo,
);

function requestClose() {
  if (props.busy) return;
  emit("update:open", false);
  emit("close");
}

function handleEscapeKeyDown(event: KeyboardEvent) {
  if (props.busy) {
    event.preventDefault();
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
  <AlertDialogRoot :open="props.open" @update:open="(next) => next || requestClose()">
    <AlertDialogPortal>
      <AlertDialogOverlay data-dialog-backdrop="" :class="styles.overlay()" @click="requestClose" />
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
          <IconButton
            :label="closeLabel"
            :tooltip="false"
            :disabled="props.busy"
            data-dialog-close=""
            :class="styles.close()"
            @click="requestClose"
          >
            <Icon :icon="X" :size="16" />
          </IconButton>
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
                  {{ cancelLabel }}
                </Button>
              </AlertDialogCancel>
              <Button
                data-confirm-action=""
                variant="primary"
                :tone="props.destructive ? 'error' : undefined"
                :disabled="props.busy"
                @click="emit('confirm')"
              >
                {{ confirmText }}
              </Button>
            </div>
          </div>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
