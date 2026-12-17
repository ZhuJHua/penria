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
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.readOnly = true;
    area.style.cssText = "position:fixed;top:0;opacity:0";
    document.body.append(area);
    area.select();
    copied = document.execCommand("copy");
    area.remove();
    button.focus({ preventScroll: true });
  }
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
