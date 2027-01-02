import { nextTick, ref } from "vue";

export function useRowFocus(control: "a" | "button", fallback: string) {
  const listRef = ref<HTMLElement | null>(null);

  function focusRow(id: string): boolean {
    const target = listRef.value?.querySelector<HTMLElement>(
      `[data-row-id="${CSS.escape(id)}"] ${control}:not(:disabled)`,
    );
    target?.focus({ preventScroll: true });
    return Boolean(target);
  }

  // Capture visible neighbours before mutation, but resolve their controls after busy clears.
  function captureRowFocus(id: string) {
    const ids = Array.from(
      listRef.value!.querySelectorAll<HTMLElement>("[data-row-id]"),
      (row) => row.dataset.rowId,
    );
    const index = ids.indexOf(id);
    const neighbours = [ids[index + 1], ids[index - 1]];

    return async () => {
      await nextTick();
      const list = listRef.value;
      if (!list || list.querySelector(`[data-row-id="${CSS.escape(id)}"]`)) return;
      if (neighbours.some((key) => key && focusRow(key))) return;
      list.querySelector<HTMLElement>(fallback)?.focus({ preventScroll: true });
    };
  }

  return { listRef, focusRow, captureRowFocus };
}
