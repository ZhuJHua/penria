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
import { type DialogFeedback, dialogStyles, hasHigherDismissableLayer } from "../dialog";
import { resolveControlElement, type UiClassValue } from "../field";
import { cn } from "../tv";
import FeedbackNote from "./FeedbackNote.vue";
import Icon from "./Icon.vue";
import IconButton from "./IconButton.vue";

const FOCUSABLE_SELECTOR = ["input", "textarea", "button", "a[href]", "summary", "[tabindex]"]
  .map((selector) => `${selector}:not(:disabled, [tabindex="-1"])`)
  .join(", ");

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

function handleOutsideInteract(event: Event) {
  if (!props.dismissible || hasHigherDismissableLayer(resolveControlElement(contentRef.value))) {
    event.preventDefault();
  }
}

/** Prefers the body over the close button, which comes first and is Reka's own default. */
function handleOpenAutoFocus(event: Event) {
  emit("openAutoFocus", event);
  if (event.defaultPrevented) return;
  const candidates =
    bodyRef.value?.querySelectorAll<HTMLElement>(
      props.initialFocusSelector ?? FOCUSABLE_SELECTOR,
    ) ?? [];
  for (const candidate of candidates) {
    candidate.focus({ preventScroll: true });
    // Hidden candidates do not take focus.
    if (document.activeElement === candidate) {
      event.preventDefault();
      return;
    }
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
        @close-auto-focus="emit('closeAutoFocus', $event)"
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
