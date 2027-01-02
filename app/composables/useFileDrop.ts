import { ref } from "vue";

/** State and listeners for an element that takes one dropped file. */
export function useFileDrop(onFile: (file: File) => void) {
  const dragging = ref(false);

  const dropListeners = {
    dragover(event: DragEvent) {
      event.preventDefault();
      dragging.value = true;
    },
    dragleave(event: DragEvent) {
      const zone = event.currentTarget as HTMLElement;
      if (!zone.contains(event.relatedTarget as Node | null)) dragging.value = false;
    },
    drop(event: DragEvent) {
      event.preventDefault();
      dragging.value = false;
      const file = event.dataTransfer?.files[0];
      if (file) onFile(file);
    },
  };

  return { dragging, dropListeners };
}
