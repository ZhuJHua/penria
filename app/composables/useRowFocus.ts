import { nextTick, ref } from "vue";

export function useRowFocus(control: "a" | "button", fallback: string) {
  const listRef = ref<HTMLElement | null>(null);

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
      if (!list) return;
      for (const key of neighbours) {
        if (!key) continue;
        const target = list.querySelector<HTMLElement>(
          `[data-row-id="${CSS.escape(key)}"] ${control}:not(:disabled)`,
        );
        if (target) return target.focus({ preventScroll: true });
      }
      list.querySelector<HTMLElement>(fallback)?.focus({ preventScroll: true });
    };
  }

  return { listRef, captureRowFocus };
}
