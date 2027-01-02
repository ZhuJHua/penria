import type { FeedbackTone, ToastItem } from "@penria/ui";
import { defineStore } from "pinia";
import { ref } from "vue";

export const useToastStore = defineStore("toast", () => {
  /** Stays set after closing so the exit animation still has content. */
  const toastItem = ref<ToastItem | null>(null);
  const toastOpen = ref(false);
  let toastSeq = 0;

  function toast(message: string, tone?: FeedbackTone) {
    toastItem.value = { id: ++toastSeq, message, tone };
    toastOpen.value = true;
  }

  return { toastItem, toastOpen, toast };
});
