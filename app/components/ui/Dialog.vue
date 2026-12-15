<script setup lang="ts">
import { X } from "lucide-vue-next";
import { nextTick, ref, useId, watch } from "vue";
import { t } from "#shared/i18n";
import { useAdminLocale } from "~/composables/useAdminLocale";
import Icon from "./Icon.vue";

const FOCUSABLE_SELECTOR = [
  'input:not([type="hidden"]):not(:disabled)',
  "textarea:not(:disabled)",
  "select:not(:disabled)",
  "button:not(:disabled)",
  "a[href]",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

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
  }>(),
  {
    variant: "dialog",
    dismissible: true,
  },
);

const emit = defineEmits<{
  close: [];
}>();

const { locale } = useAdminLocale();
const dialogRef = ref<HTMLDialogElement | null>(null);
const bodyRef = ref<HTMLDivElement | null>(null);
const triggerEl = ref<HTMLElement | null>(null);
const generatedId = useId();
const titleId = `${props.id ?? generatedId}-title`;

watch(
  () => props.open,
  async (isOpen) => {
    const dialog = dialogRef.value;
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
  { flush: "post" },
);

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
    :class="['dialog', props.variant === 'drawer' && 'drawer']"
    @pointerdown="handlePointerDown"
    @cancel="handleCancel"
  >
    <div v-if="props.open" class="dialog-inner">
      <div class="dialog-head">
        <h2 :id="titleId">{{ props.title }}</h2>
        <button
          type="button"
          class="quiet icon-button"
          data-dialog-close=""
          :aria-label="t(locale, 'close')"
          :disabled="!props.dismissible"
          @click="props.dismissible && emit('close')"
        >
          <Icon :icon="X" />
        </button>
      </div>
      <div ref="bodyRef" data-dialog-body="">
        <slot />
      </div>
    </div>
  </dialog>
</template>
