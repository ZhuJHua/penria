import { copyText } from "./copy";
import { enhanceDiagrams } from "./diagrams";
import { enhanceRichBlocks, revealHashTarget } from "./rich-blocks";

function safeDecodeHash(hash: string): string {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return "";
  }
}

const article = document.querySelector<HTMLElement>("[data-article]");
if (article) mountReader(article);
function mountReader(prose: HTMLElement) {
  enhanceDiagrams(prose);
  enhanceRichBlocks(prose);
  if (location.hash.length > 1) {
    const targetId = safeDecodeHash(location.hash);
    if (targetId) revealHashTarget(prose, targetId);
  }
  const { postId, copyCodeLabel, permalink } = prose.dataset;
  if (postId)
    void fetch(`/api/posts/${encodeURIComponent(postId)}/view`, {
      method: "POST",
      keepalive: true,
    }).catch(() => {});

  const progress = document.querySelector<HTMLElement>(".reader-progress")!;
  const links = document.querySelectorAll<HTMLAnchorElement>(".toc-links a");
  const headings = [...prose.querySelectorAll<HTMLElement>(":is(h2,h3,h4)[id]")];
  const mobile = document.querySelector<HTMLDetailsElement>(".toc-inline");
  let active: string | undefined;
  function update() {
    const end = prose.getBoundingClientRect().bottom + scrollY - innerHeight;
    const fraction = end <= 0 ? 1 : Math.min(1, Math.max(0, scrollY / end));
    progress.style.setProperty("--reading-progress", String(fraction));
    const top =
      document.getElementById("site-header")!.offsetHeight + (mobile?.offsetHeight ?? 0) + 24;
    const current = (headings.findLast((h) => h.getBoundingClientRect().top <= top) ?? headings[0])
      ?.id;
    if (current === active) return;
    active = current;
    for (const link of links) {
      if (decodeURIComponent(link.hash.slice(1)) === current)
        link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
  }
  let frame = 0;
  function schedule() {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
  }
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  const observer = new ResizeObserver(schedule);
  observer.observe(prose);
  observer.observe(document.querySelector(".reader-center")!);
  update();

  for (const anchor of prose.querySelectorAll(".heading-anchor"))
    anchor.setAttribute("aria-label", permalink!);
  for (const button of prose.querySelectorAll("[data-copy-code]"))
    button.textContent = copyCodeLabel!;
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLElement>("[data-article] [data-copy-code]");
    if (button) {
      const code = button.closest("[data-code-block]")?.querySelector("pre");
      if (code) void copyText(button, code.textContent);
      return;
    }
    const link = event.target.closest<HTMLAnchorElement>(".toc-links a,.heading-anchor");
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const id = safeDecodeHash(link.hash);
    if (!id) return;
    const heading = revealHashTarget(prose, id) ?? headings.find((h) => h.id === id);
    if (!heading) return;
    event.preventDefault();
    if (mobile) mobile.open = false;
    if (location.hash !== link.hash) history.pushState(null, "", link.hash);
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({
      block: "start",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
    schedule();
  });
}
