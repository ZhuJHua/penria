<script setup lang="ts">
import { X } from "@lucide/vue";
import {
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from "reka-ui";
import { type ComponentPublicInstance, computed, ref } from "vue";
import { useUiLabel } from "../config";
import {
  type DialogFeedback,
  dialogStyles,
  hasHigherDismissableLayer,
  useDialogReturnFocus,
} from "../dialog";
import { resolveControlElement, type UiClassValue } from "../field";
import { cn } from "../tv";
import FeedbackNote from "./FeedbackNote.vue";
import Icon from "./Icon.vue";
import IconButton from "./IconButton.vue";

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
    /** Fully controlled: use v-model:open, or `:open` with `@close` when it derives from other state. */
    open: boolean;
    title: string;
    id?: string;
    variant?: "dialog" | "drawer" | "menu" | "search";
    size?: "default" | "wide";
    feedback?: DialogFeedback | null;
    initialFocusSelector?: string;
    dismissible?: boolean;
    class?: UiClassValue;
  }>(),
  {
    variant: "dialog",
    size: "default",
    dismissible: true,
  },
);

const emit = defineEmits<{
  "update:open": [open: boolean];
  close: [];
  openAutoFocus: [event: Event];
  closeAutoFocus: [event: Event];
  escapeKeyDown: [event: KeyboardEvent];
}>();

defineSlots<{
  default?: () => unknown;
  /** Replaces the visible title; the title stays available to assistive technology. */
  header?: () => unknown;
  /** Stays in place between the header and the scrolling body. */
  toolbar?: () => unknown;
  /** Stays in place below the scrolling body. */
  footer?: () => unknown;
}>();

const closeLabel = useUiLabel("close");
const contentRef = ref<ComponentPublicInstance | HTMLElement | null>(null);
const bodyRef = ref<HTMLDivElement | null>(null);

const styles = computed(() => dialogStyles({ variant: props.variant, size: props.size }));
const { handleCloseAutoFocus } = useDialogReturnFocus(() => props.open);
const isMenu = computed(() => props.variant === "menu");

function handleOpenChange(nextOpen: boolean) {
  if (!nextOpen && props.dismissible) {
    emit("update:open", false);
    emit("close");
  }
}

function handleEscapeKeyDown(event: KeyboardEvent) {
  if (props.dismissible) emit("escapeKeyDown", event);
  else event.preventDefault();
}

function onCloseAutoFocus(event: Event) {
  emit("closeAutoFocus", event);
  if (!event.defaultPrevented) handleCloseAutoFocus(event);
}

function handleOutsideInteract(event: Event) {
  if (!props.dismissible || hasHigherDismissableLayer(resolveControlElement(contentRef.value))) {
    event.preventDefault();
  }
}

function handleOpenAutoFocus(event: Event) {
  emit("openAutoFocus", event);
  if (event.defaultPrevented) return;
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
        @close-auto-focus="onCloseAutoFocus"
        @escape-key-down="handleEscapeKeyDown"
        @pointer-down-outside="handleOutsideInteract"
        @interact-outside="handleOutsideInteract"
        @focus-outside="handleOutsideInteract"
      >
        <div :class="styles.header()">
          <DialogTitle :class="$slots.header ? 'sr-only' : styles.title()">
            {{ props.title }}
          </DialogTitle>
          <slot name="header" />
          <DialogClose as-child>
            <IconButton
              :label="closeLabel"
              :tooltip="false"
              :disabled="!props.dismissible"
              data-dialog-close=""
              :class="styles.close()"
            >
              <Icon :icon="X" :size="isMenu ? 22 : 16" />
            </IconButton>
          </DialogClose>
        </div>

        <slot name="toolbar" />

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

        <div v-if="$slots.footer" data-dialog-footer="" :class="styles.footer()">
          <slot name="footer" />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
