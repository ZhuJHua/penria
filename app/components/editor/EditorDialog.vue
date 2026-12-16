<script setup lang="ts">
import { X } from "lucide-vue-next";
import { nextTick, onBeforeUnmount, ref, watch } from "vue";
import { type Locale, t } from "#shared/i18n";
import { EDITOR_UI } from "./editor-helpers";

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    locale: Locale;
    variant?: "modal" | "drawer";
    dismissible?: boolean;
    id?: string;
    initialFocusSelector?: string;
  }>(),
  {
    variant: "modal",
    dismissible: true,
    id: undefined,
    initialFocusSelector: undefined,
  },
);

const emit = defineEmits<{
  close: [];
}>();

const dialogRef = ref<HTMLDialogElement | null>(null);

function syncDialog(isOpen: boolean) {
  const el = dialogRef.value;
  if (!el) return;
  if (isOpen) {
    if (!el.open) {
      el.showModal();
    }
    if (props.initialFocusSelector) {
      void nextTick(() => {
        const target = el.querySelector<HTMLElement>(props.initialFocusSelector!);
        target?.focus();
      });
    }
  } else if (el.open) {
    el.close();
  }
}

watch(
  () => props.open,
  (isOpen) => {
    void nextTick(() => syncDialog(isOpen));
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (dialogRef.value?.open) {
    dialogRef.value.close();
  }
});

function handleCancel(event: Event) {
  event.preventDefault();
  if (props.dismissible) {
    emit("close");
  }
}

function handleBackdropClick(event: MouseEvent) {
  if (!props.dismissible) return;
  if (event.target === dialogRef.value) {
    emit("close");
  }
}
</script>

<template>
  <dialog
    :id="id"
    ref="dialogRef"
    :class="[
      'dialog text-ink bg-paper border border-hairline max-w-none p-0',
      variant === 'drawer'
        ? 'my-0 me-0 ms-auto h-[100dvh] max-h-[100dvh] w-[min(440px,100%)] rounded-none'
        : 'm-auto w-[min(560px,calc(100%-24px))] sm:w-[min(560px,calc(100%-40px))] max-h-[min(86dvh,720px)] rounded-[3px]',
    ]"
    :aria-label="title"
    @cancel="handleCancel"
    @click="handleBackdropClick"
    @keydown.esc="handleCancel"
  >
    <div
      v-if="open"
      :class="[
        'min-w-0',
        variant === 'drawer'
          ? 'pt-5 pb-[calc(24px+env(safe-area-inset-bottom))] ps-[max(16px,env(safe-area-inset-left))] pe-[max(16px,env(safe-area-inset-right))] md:ps-6 md:pe-[max(24px,env(safe-area-inset-right))]'
          : 'pt-5 pb-6 px-4 md:px-6',
      ]"
    >
      <div class="flex items-center justify-between gap-2 mb-3">
        <h2 class="font-serif font-reading-semibold text-[26px] leading-[1.4] m-0">
          {{ title }}
        </h2>
        <button
          v-if="dismissible"
          type="button"
          :class="EDITOR_UI.iconButton"
          :aria-label="t(locale, 'close')"
          @click="emit('close')"
        >
          <X :size="16" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        </button>
      </div>
      <slot />
    </div>
  </dialog>
</template>
