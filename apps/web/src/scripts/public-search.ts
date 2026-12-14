import type { SearchResultItem } from "@/components/reader/types";

export function initSearch(dialog: HTMLDialogElement) {
  const input = dialog.querySelector("input")!;
  const list = dialog.querySelector<HTMLElement>("[role=listbox]")!;
  const status = dialog.querySelector<HTMLElement>("[role=status]")!;
  const retry = dialog.querySelector<HTMLButtonElement>("[data-retry]")!;
  let selected = -1;
  let timer: number;
  let request: AbortController | undefined;
  let composing = false;

  function select(index: number) {
    list.children[selected]?.setAttribute("aria-selected", "false");
    selected = index;
    const option = list.children[index]!;
    option.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
  }

  function reset() {
    clearTimeout(timer);
    request?.abort();
    list.replaceChildren();
    status.textContent = "";
    retry.hidden = true;
    selected = -1;
    input.removeAttribute("aria-activedescendant");
    input.setAttribute("aria-expanded", "false");
  }

  async function search(query: string) {
    const controller = new AbortController();
    request = controller;
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
        signal: controller.signal,
      });
      if (!res.ok) throw new Error();
      const { results }: { results: SearchResultItem[] } = await res.json();
      if (controller.signal.aborted) return;
      status.textContent = results.length ? "" : dialog.dataset.empty!;
      for (const [index, result] of results.entries()) {
        const link = document.createElement("a");
        link.href = `/posts/${encodeURIComponent(result.slug)}`;
        link.className = "search-result";
        link.id = `result-${index}`;
        link.tabIndex = -1;
        link.setAttribute("role", "option");
        link.setAttribute("aria-selected", "false");
        const title = document.createElement("span");
        title.className = "result-title";
        title.textContent = result.title;
        const snippet = document.createElement("span");
        snippet.className = "meta";
        snippet.textContent = result.snippet;
        link.append(title, snippet);
        list.append(link);
      }
      if (results.length) {
        input.setAttribute("aria-expanded", "true");
        select(0);
      }
    } catch {
      if (controller.signal.aborted) return;
      status.textContent = dialog.dataset.error!;
      retry.hidden = false;
    }
  }

  function schedule() {
    reset();
    const query = input.value.trim();
    if (!query || composing || !dialog.open) return;
    status.textContent = dialog.dataset.loading!;
    timer = window.setTimeout(() => void search(query), 160);
  }
  retry.addEventListener("click", () => {
    input.focus();
    schedule();
  });
  input.addEventListener("compositionstart", () => {
    composing = true;
    reset();
  });
  input.addEventListener("compositionend", () => {
    composing = false;
    schedule();
  });
  input.addEventListener("input", (event) => {
    if (!(event instanceof InputEvent && event.isComposing)) schedule();
  });
  input.addEventListener("keydown", (event) => {
    if (composing || event.isComposing) return;
    const length = list.children.length;
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
    } else if (length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      select((selected + (event.key === "ArrowDown" ? 1 : -1) + length) % length);
    } else if (event.key === "Enter" && selected >= 0) {
      event.preventDefault();
      (list.children[selected] as HTMLAnchorElement).click();
    }
  });
  dialog.addEventListener("close", () => {
    reset();
    input.value = "";
  });
  schedule();
}
