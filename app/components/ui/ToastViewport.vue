<script setup lang="ts">
import { cva } from "class-variance-authority";
import { X } from "lucide-vue-next";
import { storeToRefs } from "pinia";
import { computed, ref, watch } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import SemanticIcon from "./SemanticIcon.vue";

const toastVariants = cva(
  [
    "toast text-[14px] wrap-anywhere",
    "animate-[ink-toast-in_var(--ink-page)_var(--ink-ease)_both]",
    "data-[motion-leaving]:animate-[ink-toast-out_var(--ink-fast)_var(--ink-exit)_both]",
    "data-[motion-leaving]:pointer-events-none motion-reduce:animate-none",
  ],
  {
    variants: {
      toned: {
        false: "bg-ink text-paper px-3.5 py-[9px]",
        true: "flex items-start gap-1.5 px-3 py-2 border border-feedback-line bg-feedback-bg text-feedback-text",
      },
    },
    defaultVariants: {
      toned: false,
    },
  },
);

const { locale } = storeToRefs(useSiteStore());
const toastStore = useToastStore();
const { toastItem } = storeToRefs(toastStore);
const { dismissToast } = toastStore;
const viewport = ref<HTMLElement | null>(null);
const modal = ref<HTMLDialogElement | null>(null);
const isError = computed(() => toastItem.value?.tone === "error");

// The browser makes controls outside a modal inert, even in the top layer.
watch([viewport, () => toastItem.value?.id], ([el, id], _, onCleanup) => {
  if (!el || !id) {
    modal.value = null;
    return;
  }
  function syncModal() {
    modal.value =
      document.activeElement?.closest<HTMLDialogElement>("dialog[open]") ??
      document.querySelector<HTMLDialogElement>("dialog[open]");
  }
  syncModal();
  document.addEventListener("toggle", syncModal, true);
  document.addEventListener("close", syncModal, true);
  onCleanup(() => {
    document.removeEventListener("toggle", syncModal, true);
    document.removeEventListener("close", syncModal, true);
  });
});

watch(
  [viewport, () => toastItem.value?.id, modal],
  ([el, id]) => {
    if (!el || !("showPopover" in el)) return;
    if (id) el.showPopover();
    else el.hidePopover();
  },
  { flush: "post" },
);
</script>

<template>
  <Teleport :to="modal ?? 'body'" :disabled="!modal">
    <div
      ref="viewport"
      popover="manual"
      class="fixed z-(--z-toast) inset-auto m-0 p-0 bg-transparent border-0 pointer-events-none bottom-[max(1.5rem,calc(1rem+env(safe-area-inset-bottom)))] end-[max(var(--gutter),env(safe-area-inset-right))] max-w-[calc(100%-2*var(--gutter))]"
      :role="isError ? 'alert' : 'status'"
      :aria-live="isError ? 'assertive' : 'polite'"
    >
      <div
        v-if="toastItem"
        :key="toastItem.id"
        :class="toastVariants({ toned: Boolean(toastItem.tone) })"
        :data-tone="toastItem.tone"
        :data-motion-leaving="toastItem.leaving ? '' : undefined"
      >
        <SemanticIcon v-if="toastItem.tone" :tone="toastItem.tone" class="mt-[0.2em]" />
        <span>{{ toastItem.message }}</span>
        <button
          v-if="isError"
          type="button"
          class="pointer-events-auto grid place-items-center shrink-0 size-7 -my-0.5 hover:bg-feedback-line"
          :aria-label="t(locale, 'dismiss')"
          @click="dismissToast"
        >
          <X :size="15" aria-hidden="true" />
        </button>
      </div>
    </div>
  </Teleport>
</template>
