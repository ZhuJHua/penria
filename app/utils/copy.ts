import { copyToClipboard } from "./format";

const timers = new WeakMap<HTMLElement, number>();

const feedback = new WeakMap<HTMLElement, { original: string; label: string }>();

export function cancelCopyFeedback(button: HTMLElement) {
  window.clearTimeout(timers.get(button));
  timers.delete(button);
  const current = feedback.get(button);
  if (current && button.textContent === current.label) button.textContent = current.original;
  feedback.delete(button);
}

export async function copyText(button: HTMLElement, text: string, copiedLabel?: string) {
  cancelCopyFeedback(button);
  const current = { original: button.textContent, label: button.textContent };
  feedback.set(button, current);
  const copied = await copyToClipboard(text);
  if (feedback.get(button) !== current || button.textContent !== current.original) return;
  const labels = document.getElementById("main")?.dataset;
  current.label =
    (copied ? (copiedLabel ?? labels?.copied) : labels?.copyFailed) ?? current.original;
  button.setAttribute("aria-live", "polite");
  button.textContent = current.label;
  timers.set(
    button,
    window.setTimeout(() => cancelCopyFeedback(button), 1800),
  );
}
