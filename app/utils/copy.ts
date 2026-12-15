const timers = new WeakMap<HTMLElement, number>();

export async function copyText(button: HTMLElement, text: string) {
  const root = document.getElementById("main")!;
  button.dataset.label ??= button.textContent;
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
  button.setAttribute("aria-live", "polite");
  button.textContent = (copied ? root.dataset.copied : root.dataset.copyFailed)!;
  clearTimeout(timers.get(button));
  timers.set(
    button,
    window.setTimeout(() => {
      button.textContent = button.dataset.label!;
    }, 1800),
  );
}
