export function enhanceDiagrams(root: HTMLElement) {
  if (!root.querySelector('figure[data-code-block][data-language="mermaid"]')) return;
  let cancelled = false;
  let dispose: (() => void) | undefined;
  void import("./public-mermaid")
    .then(({ mountDiagrams }) => {
      if (!cancelled) dispose = mountDiagrams(root);
    })
    .catch(() => {
      /* Keep the readable source if the optional chunk is unavailable. */
    });
  return () => {
    cancelled = true;
    dispose?.();
  };
}
