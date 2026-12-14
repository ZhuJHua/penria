import { useSite } from "@/lib/preferences";
import { SemanticIcon } from "./icon";

export function ToastViewport() {
  const { toastItem } = useSite();
  if (!toastItem) return null;

  return (
    <div
      key={toastItem.id}
      className="toast"
      role="status"
      aria-live="polite"
      data-tone={toastItem.tone}
      data-motion-leaving={toastItem.leaving ? "" : undefined}
    >
      {toastItem.tone ? <SemanticIcon tone={toastItem.tone} /> : null}
      <span>{toastItem.message}</span>
    </div>
  );
}
