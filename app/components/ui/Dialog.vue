<script lang="ts">
export {
  type DialogFeedback,
  dialogStyles,
  type FocusReturnTarget,
  hasHigherDismissableLayer,
  type UseNavDrawerOptions,
  useDialogReturnFocus,
  useNavDrawer,
} from "./dialog-shared";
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
import { type ComponentPublicInstance, computed, ref } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import { buttonVariants } from "./Button.vue";
import {
  type DialogFeedback,
  dialogStyles,
  type FocusReturnTarget,
  hasHigherDismissableLayer,
  useDialogReturnFocus,
} from "./dialog-shared";
import FeedbackNote from "./FeedbackNote.vue";
import { resolveControlElement, type UiClassValue } from "./field-utils";
import Icon from "./Icon.vue";
import { cn } from "./tv";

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

const styles = computed(() => dialogStyles({ variant: props.variant, size: props.size }));
const { handleCloseAutoFocus } = useDialogReturnFocus(
  () => props.open,
  () => props.returnFocusTo,
);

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
  if (!props.dismissible || hasHigherDismissableLayer(resolveControlElement(contentRef.value))) {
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
