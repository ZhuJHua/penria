import { type Locale, parseLocale, t } from "#shared/i18n";

export interface LightboxOptions {
  locale?: Locale;
  caption?: string;
  trigger?: HTMLElement | null;
}

type MediaKind = "image" | "svg";

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5] as const;

let lightboxSeq = 0;
let activeLightbox: { root: HTMLElement | null; close: () => void } | null = null;

function resolveLocale(locale?: Locale): Locale {
  return locale ?? parseLocale(document.documentElement.lang);
}

export function isZoomableImage(img: HTMLImageElement): boolean {
  if (img.getAttribute("aria-hidden") === "true") return false;
  if (img.closest("a, button, .audio-card, .article-cover")) return false;
  return Boolean(img.currentSrc || img.src);
}

function getImageCaption(img: HTMLImageElement): string {
  const figcaption = img.closest("figure")?.querySelector("figcaption")?.textContent?.trim();
  return figcaption || img.alt.trim();
}

function scopeSvgIds(svg: SVGSVGElement, prefix: string) {
  const ids = new Map<string, string>();
  for (const el of [svg, ...svg.querySelectorAll("[id]")]) {
    const oldId = el.id;
    if (!oldId) continue;
    const nextId = `${prefix}${oldId}`;
    ids.set(oldId, nextId);
    el.id = nextId;
  }
  if (ids.size === 0) return;

  const replaceUrl = (value: string) =>
    value.replace(/url\((['"]?)#([^)'"]+)\1\)/g, (match, quote: string, id: string) => {
      const next = ids.get(id);
      return next ? `url(${quote}#${next}${quote})` : match;
    });

  for (const el of [svg, ...svg.querySelectorAll("*")]) {
    for (const attr of [...el.attributes]) {
      if (attr.name === "href" || attr.name === "xlink:href") {
        if (attr.value.startsWith("#")) {
          const next = ids.get(attr.value.slice(1));
          if (next) el.setAttribute(attr.name, `#${next}`);
        }
      } else if (attr.value.includes("url(")) {
        el.setAttribute(attr.name, replaceUrl(attr.value));
      }
    }
    if (el.tagName.toLowerCase() === "style" && el.textContent) {
      el.textContent = el.textContent.replace(/#([A-Za-z_][\w:-]*)/g, (match, id: string) => {
        const next = ids.get(id);
        return next ? `#${next}` : match;
      });
    }
  }
}

export function computeFitScale(
  stageWidth: number,
  stageHeight: number,
  baseWidth: number,
  baseHeight: number,
  kind: MediaKind,
): number {
  const padding = kind === "svg" ? (stageWidth >= 640 ? 80 : 52) : stageWidth >= 640 ? 48 : 28;
  const availW = Math.max(120, stageWidth - padding);
  const availH = Math.max(120, stageHeight - padding);
  const raw = Math.min(availW / baseWidth, availH / baseHeight);
  const maxFit = kind === "svg" ? 1.5 : 1;
  return Math.max(0.1, Math.min(maxFit, raw));
}

function openDialog(
  kind: MediaKind,
  mediaEl: HTMLElement | SVGSVGElement,
  getBaseSize: () => { width: number; height: number },
  options: LightboxOptions,
  ownerRoot: HTMLElement | null = null,
) {
  activeLightbox?.close();

  const locale = resolveLocale(options.locale);
  const trigger =
    options.trigger ??
    (document.activeElement instanceof HTMLElement ? document.activeElement : null);

  const dialog = document.createElement("dialog");
  dialog.className = "media-lightbox";
  dialog.setAttribute("aria-label", t(locale, "lightboxLabel"));
  dialog.dataset.mediaKind = kind;

  const shell = document.createElement("div");
  shell.className = "media-lightbox-shell";

  const bar = document.createElement("header");
  bar.className = "media-lightbox-bar";

  const captionEl = document.createElement("p");
  captionEl.className = "media-lightbox-caption";
  if (options.caption) {
    captionEl.textContent = options.caption;
  } else {
    captionEl.hidden = true;
  }

  const controls = document.createElement("div");
  controls.className = "media-lightbox-controls";

  const zoomOutBtn = document.createElement("button");
  zoomOutBtn.type = "button";
  zoomOutBtn.className = "media-lightbox-btn";
  zoomOutBtn.textContent = "−";
  zoomOutBtn.setAttribute("aria-label", t(locale, "lightboxZoomOut"));

  const fitBtn = document.createElement("button");
  fitBtn.type = "button";
  fitBtn.className = "media-lightbox-btn media-lightbox-zoom";
  fitBtn.setAttribute("aria-label", t(locale, "lightboxReset"));

  const zoomInBtn = document.createElement("button");
  zoomInBtn.type = "button";
  zoomInBtn.className = "media-lightbox-btn";
  zoomInBtn.textContent = "+";
  zoomInBtn.setAttribute("aria-label", t(locale, "lightboxZoomIn"));

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "media-lightbox-btn media-lightbox-close";
  closeBtn.textContent = "×";
  closeBtn.setAttribute("aria-label", t(locale, "close"));

  controls.append(zoomOutBtn, fitBtn, zoomInBtn, closeBtn);
  bar.append(captionEl, controls);

  const stage = document.createElement("div");
  stage.className = "media-lightbox-stage";

  const content = document.createElement("div");
  content.className = "media-lightbox-content";
  mediaEl.classList.add("media-lightbox-media");
  content.append(mediaEl);
  stage.append(content);
  shell.append(bar, stage);
  dialog.append(shell);

  let mode: "fit" | "manual" = "fit";
  let manualScale = 1;
  let currentScale = 1;

  function renderScale() {
    const { width: baseW, height: baseH } = getBaseSize();
    if (baseW <= 0 || baseH <= 0) return;

    const fitScale = computeFitScale(stage.clientWidth, stage.clientHeight, baseW, baseH, kind);
    currentScale = mode === "fit" ? fitScale : manualScale;

    mediaEl.style.width = `${Math.max(1, Math.round(baseW * currentScale))}px`;
    mediaEl.style.height = `${Math.max(1, Math.round(baseH * currentScale))}px`;

    fitBtn.textContent =
      mode === "fit" ? t(locale, "lightboxFit") : `${Math.round(currentScale * 100)}%`;
    zoomOutBtn.disabled = mode === "manual" && manualScale <= ZOOM_STEPS[0] + 0.01;
    zoomInBtn.disabled =
      mode === "manual" && manualScale >= ZOOM_STEPS[ZOOM_STEPS.length - 1]! - 0.01;
    content.dataset.zoomState = mode === "fit" ? "fit" : "zoomed";
  }

  function zoomIn() {
    const next = ZOOM_STEPS.find((step) => step > currentScale + 0.02);
    if (next === undefined) return;
    mode = "manual";
    manualScale = next;
    renderScale();
  }

  function zoomOut() {
    const prev = [...ZOOM_STEPS].reverse().find((step) => step < currentScale - 0.02);
    if (prev === undefined) {
      mode = "fit";
      renderScale();
      return;
    }
    mode = "manual";
    manualScale = prev;
    renderScale();
  }

  function toggleFit() {
    if (mode === "fit") {
      mode = "manual";
      manualScale = currentScale >= 0.95 ? 1.5 : 1;
    } else {
      mode = "fit";
    }
    renderScale();
  }

  let closed = false;
  function cleanup() {
    if (closed) return;
    closed = true;
    window.removeEventListener("resize", onResize);
    if (activeLightbox?.close === close) activeLightbox = null;
    dialog.remove();
    if (trigger?.isConnected) {
      trigger.focus({ preventScroll: true });
    }
  }

  function close() {
    if (dialog.open) {
      dialog.close();
    } else {
      cleanup();
    }
  }

  const onResize = () => {
    if (mode === "fit") renderScale();
  };

  zoomOutBtn.addEventListener("click", zoomOut);
  fitBtn.addEventListener("click", toggleFit);
  zoomInBtn.addEventListener("click", zoomIn);
  closeBtn.addEventListener("click", close);
  content.addEventListener("click", toggleFit);

  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target === stage) close();
  });

  dialog.addEventListener("keydown", (event) => {
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      zoomIn();
    } else if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      zoomOut();
    } else if (event.key === "0") {
      event.preventDefault();
      mode = "fit";
      renderScale();
    }
  });

  dialog.addEventListener("close", cleanup);

  document.body.append(dialog);
  dialog.showModal();
  activeLightbox = { root: ownerRoot, close };
  window.addEventListener("resize", onResize);

  if (mediaEl instanceof HTMLImageElement && !mediaEl.complete) {
    mediaEl.addEventListener("load", () => renderScale(), { once: true });
  }
  renderScale();
  closeBtn.focus({ preventScroll: true });
}

export function openImageLightbox(
  img: HTMLImageElement,
  options: LightboxOptions = {},
  ownerRoot: HTMLElement | null = null,
) {
  const clone = document.createElement("img");
  clone.src = img.currentSrc || img.src;
  clone.alt = img.alt;
  clone.decoding = "async";

  const rect = img.getBoundingClientRect();
  const getBaseSize = () => ({
    width: clone.naturalWidth || img.naturalWidth || rect.width,
    height: clone.naturalHeight || img.naturalHeight || rect.height,
  });

  openDialog(
    "image",
    clone,
    getBaseSize,
    {
      ...options,
      caption: options.caption ?? getImageCaption(img),
      trigger: options.trigger ?? img,
    },
    ownerRoot,
  );
}

export function openSvgLightbox(
  svg: SVGSVGElement,
  options: LightboxOptions = {},
  ownerRoot: HTMLElement | null = null,
) {
  const vb = svg.viewBox.baseVal;
  const rect = svg.getBoundingClientRect();
  const baseWidth = vb.width > 0 ? vb.width : rect.width;
  const baseHeight = vb.height > 0 ? vb.height : rect.height;

  const clone = svg.cloneNode(true) as SVGSVGElement;
  if (!(vb.width > 0 && vb.height > 0) && baseWidth > 0 && baseHeight > 0) {
    clone.setAttribute("viewBox", `0 0 ${baseWidth} ${baseHeight}`);
  }
  clone.removeAttribute("width");
  clone.removeAttribute("height");
  clone.removeAttribute("style");
  clone.setAttribute("preserveAspectRatio", "xMidYMid meet");
  scopeSvgIds(clone, `lb-${++lightboxSeq}-`);

  openDialog(
    "svg",
    clone,
    () => ({ width: baseWidth, height: baseHeight }),
    {
      ...options,
      trigger: options.trigger ?? svg.closest<HTMLElement>(".diagram"),
    },
    ownerRoot,
  );
}

export function enhanceMediaLightbox(
  root: HTMLElement,
  options: { getLocale?: () => Locale } = {},
): () => void {
  const onClick = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const img = event.target.closest<HTMLImageElement>("img");
    if (!img || !root.contains(img) || !isZoomableImage(img)) return;
    openImageLightbox(img, { locale: options.getLocale?.(), trigger: img }, root);
  };

  root.addEventListener("click", onClick);
  return () => {
    root.removeEventListener("click", onClick);
    if (activeLightbox?.root === root) activeLightbox.close();
  };
}
