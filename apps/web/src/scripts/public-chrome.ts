import { LOCALE_COOKIE, storePreferenceCookie } from "@/lib/site";
import {
  applyThemeToDocument,
  DARK_MEDIA_QUERY,
  nextTheme,
  parseThemePreference,
  THEME_COOKIE,
} from "@/lib/theme";
import { copyText } from "./copy";

const root = document.documentElement;
const header = document.querySelector<HTMLElement>("#site-header")!;
const toc = document.querySelector(".toc-inline summary");
function measure() {
  root.style.setProperty("--header-height", `${header.offsetHeight}px`);
  root.style.setProperty("--toc-bar-height", `${toc?.getBoundingClientRect().height ?? 0}px`);
}
const observer = new ResizeObserver(measure);
observer.observe(header);
if (toc) observer.observe(toc);
measure();

const appearance = header.querySelector<HTMLButtonElement>("[data-themes]")!;
const labels = JSON.parse(appearance.dataset.themes!);
let theme = parseThemePreference(root.dataset.themePref);
function syncTheme() {
  applyThemeToDocument(theme);
  appearance.title = labels[theme];
  appearance.setAttribute("aria-label", labels[theme]);
}
syncTheme();
matchMedia(DARK_MEDIA_QUERY).addEventListener("change", syncTheme);
appearance.addEventListener("click", () => {
  theme = nextTheme(theme);
  storePreferenceCookie(THEME_COOKIE, theme);
  syncTheme();
});
const language = header.querySelector<HTMLButtonElement>("[data-locale]")!;
language.addEventListener("click", () => {
  storePreferenceCookie(LOCALE_COOKIE, language.dataset.locale!);
  location.reload();
});

const preferences = header.querySelector<HTMLButtonElement>("[aria-controls=preferences]")!;
function setOpen(open: boolean) {
  preferences.setAttribute("aria-expanded", String(open));
}
preferences.addEventListener("click", () => setOpen(preferences.ariaExpanded !== "true"));
function closeOutside(event: Event) {
  if (
    event.target instanceof Element &&
    !event.target.closest("#preferences, [aria-controls=preferences]")
  )
    setOpen(false);
}
document.addEventListener("pointerdown", closeOutside);
document.addEventListener("focusin", closeOutside);
matchMedia("(max-width:640px)").addEventListener("change", () => setOpen(false));

const trigger = header.querySelector<HTMLButtonElement>("[data-open-search]")!;
const isApple = /Mac|iPhone|iPad/.test(navigator.platform);
const shortcutHint = isApple ? "⌘K" : "Ctrl K";
const searchLabel = trigger.getAttribute("aria-label");
if (searchLabel) trigger.title = `${searchLabel} (${shortcutHint})`;
const dialog = document.querySelector<HTMLDialogElement>(".search-dialog")!;
let initialized = false;
async function openSearch() {
  setOpen(false);
  if (dialog.open) return;
  dialog.showModal();
  dialog.querySelector("input")!.focus();
  if (initialized) return;
  try {
    const { initSearch } = await import("./public-search");
    if (!initialized) initSearch(dialog);
    initialized = true;
  } catch {
    dialog.querySelector("[role=status]")!.textContent = dialog.dataset.error!;
    const retry = dialog.querySelector<HTMLButtonElement>("[data-retry]")!;
    retry.hidden = false;
    retry.onclick = () => {
      retry.onclick = null;
      dialog.close();
      void openSearch();
    };
  }
}
trigger.addEventListener("click", openSearch);
document.addEventListener("keydown", (event) => {
  if (event.isComposing) return;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    void openSearch();
  } else if (event.key === "Escape" && preferences.ariaExpanded === "true") {
    setOpen(false);
    preferences.focus();
  }
});

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-copy-url]")) {
  button.addEventListener("click", () => copyText(button, button.dataset.copyUrl!));
}

function initQuote(box: HTMLElement) {
  const line = box.querySelector(".quote-line")!;
  const source = box.querySelector(".epigraph-source")!;
  const button = box.querySelector("button")!;
  const lines: string[] = JSON.parse(box.dataset.lines ?? "[]");
  async function refresh() {
    if (lines.length) {
      const options = lines.filter((text) => text !== line.textContent);
      line.textContent = options[Math.floor(Math.random() * options.length)] ?? lines[0]!;
      return;
    }
    button.disabled = true;
    try {
      const url = new URL("https://v1.hitokoto.cn/");
      if (box.dataset.hitokoto) url.searchParams.set("c", box.dataset.hitokoto);
      const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (!res.ok) return;
      const data = await res.json();
      if (!data.hitokoto?.trim()) return;
      line.textContent = data.hitokoto;
      source.textContent = [data.from_who, data.from].filter(Boolean).join(" · ");
      box.hidden = false;
    } catch {
      // Keep the last quote or server-rendered fallback when offline.
    } finally {
      button.disabled = false;
    }
  }
  button.addEventListener("click", refresh);
  if (box.hasAttribute("data-hitokoto")) void refresh();
}
const quote = document.querySelector<HTMLElement>("[data-lines],[data-hitokoto]");
if (quote) initQuote(quote);
