import { type Locale, parseLocale, t } from "#shared/i18n";
import { isRectVisible } from "./content-entrance";
import { computeFitScale, type LightboxOptions, type MediaKind } from "./media-lightbox";
import {
  animateZoom,
  type Box,
  boxTransform,
  type MotionHandle,
  placeAt,
  springTo,
} from "./motion";

const ICON_MINUS =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/></svg>';
const ICON_PLUS =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg>';
const ICON_CLOSE =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

/** A pull this far, or a flick this fast, closes the lightbox. */
const PULL_CLOSE_PX = 96;
const PULL_CLOSE_PX_PER_MS = 0.5;

let lightboxSeq = 0;
let activeLightbox: { root: HTMLElement | null; close: () => void } | null = null;

function shrink({ left, top, width, height }: DOMRect): Box {
  return {
    left: left + width * 0.02,
    top: top + height * 0.02,
    width: width * 0.96,
    height: height * 0.96,
  };
}

function resolveLocale(locale?: Locale): Locale {
  return locale ?? parseLocale(document.documentElement.lang);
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

function prepareSvgClone(svg: SVGSVGElement) {
  const vb = svg.viewBox.baseVal;
  const rect = svg.getBoundingClientRect();
  const width = vb.width > 0 ? vb.width : rect.width;
  const height = vb.height > 0 ? vb.height : rect.height;

  const clone = svg.cloneNode(true) as SVGSVGElement;
  if (!(vb.width > 0 && vb.height > 0) && width > 0 && height > 0) {
    clone.setAttribute("viewBox", `0 0 ${width} ${height}`);
  }
  clone.removeAttribute("width");
  clone.removeAttribute("height");
  clone.removeAttribute("style");
  clone.setAttribute("preserveAspectRatio", "xMidYMid meet");
  scopeSvgIds(clone, `lb-${++lightboxSeq}-`);
  return { clone, width, height };
}

function getZoomSteps(fitScale: number): number[] {
  const minScale = Math.min(fitScale, 0.5);
  const maxScale = Math.max(2.5, fitScale * 2.5);
  const candidates = [
    minScale,
    fitScale,
    fitScale * 1.35,
    fitScale * 1.8,
    fitScale * 2.5,
    fitScale * 3.5,
    0.5,
    0.75,
    1,
    1.25,
    1.5,
    2,
    2.5,
    maxScale,
  ]
    .filter((s) => s >= minScale - 1e-4 && s <= maxScale + 1e-4)
    .sort((a, b) => a - b);

  const steps: number[] = [];
  for (const s of candidates) {
    const prev = steps[steps.length - 1];
    if (prev === undefined || s / prev >= 1.15) {
      steps.push(s);
    } else if (Math.abs(s - fitScale) < 1e-4 || Math.abs(s - 1) < 1e-4) {
      steps[steps.length - 1] = s;
    }
  }
  return steps;
}

function openDialog(
  kind: MediaKind,
  initialMediaEl: HTMLElement | SVGSVGElement,
  initialGetBaseSize: () => { width: number; height: number },
  options: LightboxOptions,
  ownerRoot: HTMLElement | null = null,
  svgSourceContainer: HTMLElement | null = null,
  sourceImage: HTMLImageElement | null = null,
) {
  activeLightbox?.close();

  const locale = resolveLocale(options.locale);
  const trigger =
    options.trigger ??
    (document.activeElement instanceof HTMLElement ? document.activeElement : null);

  let mediaEl = initialMediaEl;
  let getBaseSize = initialGetBaseSize;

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
  zoomOutBtn.innerHTML = ICON_MINUS;
  zoomOutBtn.setAttribute("aria-label", t(locale, "lightboxZoomOut"));

  const fitBtn = document.createElement("button");
  fitBtn.type = "button";
  fitBtn.className = "media-lightbox-btn media-lightbox-zoom";
  fitBtn.setAttribute("aria-label", t(locale, "lightboxReset"));

  const zoomInBtn = document.createElement("button");
  zoomInBtn.type = "button";
  zoomInBtn.className = "media-lightbox-btn";
  zoomInBtn.innerHTML = ICON_PLUS;
  zoomInBtn.setAttribute("aria-label", t(locale, "lightboxZoomIn"));

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "media-lightbox-btn media-lightbox-close";
  closeBtn.innerHTML = ICON_CLOSE;
  closeBtn.setAttribute("aria-label", t(locale, "close"));

  controls.append(zoomOutBtn, fitBtn, zoomInBtn, closeBtn);
  bar.append(captionEl, controls);

  const stage = document.createElement("div");
  stage.className = "media-lightbox-stage";

  const content = document.createElement("div");
  content.className = "media-lightbox-content";
  mediaEl.classList.add("media-lightbox-media");
  if (mediaEl instanceof HTMLImageElement) mediaEl.draggable = false;
  content.append(mediaEl);
  stage.append(content);
  shell.append(bar, stage);
  dialog.append(shell);

  let mode: "fit" | "manual" = "fit";
  let manualScale = 1;
  let currentScale = 1;
  let currentFitScale = 1;

  function renderScale(preserveCenter = false) {
    const { width: baseW, height: baseH } = getBaseSize();
    if (baseW <= 0 || baseH <= 0) return;

    const prevScale = currentScale;
    const prevScrollW = stage.scrollWidth;
    const prevScrollH = stage.scrollHeight;
    const centerX =
      prevScrollW > 0 ? (stage.scrollLeft + stage.clientWidth / 2) / prevScrollW : 0.5;
    const centerY =
      prevScrollH > 0 ? (stage.scrollTop + stage.clientHeight / 2) / prevScrollH : 0.5;

    currentFitScale = computeFitScale(stage.clientWidth, stage.clientHeight, baseW, baseH, kind);
    const steps = getZoomSteps(currentFitScale);
    const minStep = steps[0] ?? currentFitScale;
    const maxStep = steps[steps.length - 1] ?? 2.5;
    currentScale = mode === "fit" ? currentFitScale : manualScale;

    mediaEl.style.width = `${Math.max(1, Math.round(baseW * currentScale))}px`;
    mediaEl.style.height = `${Math.max(1, Math.round(baseH * currentScale))}px`;

    if (preserveCenter && prevScale > 0 && Math.abs(currentScale - prevScale) > 1e-4) {
      stage.scrollLeft = Math.max(0, centerX * stage.scrollWidth - stage.clientWidth / 2);
      stage.scrollTop = Math.max(0, centerY * stage.scrollHeight - stage.clientHeight / 2);
    }

    fitBtn.textContent =
      mode === "fit" ? t(locale, "lightboxFit") : `${Math.round(currentScale * 100)}%`;
    fitBtn.setAttribute(
      "aria-label",
      mode === "fit"
        ? currentScale < 0.95
          ? t(locale, "lightboxActualSize")
          : t(locale, "lightboxZoomIn")
        : t(locale, "lightboxFit"),
    );
    zoomOutBtn.disabled = currentScale <= minStep * 1.02;
    zoomInBtn.disabled = currentScale >= maxStep * 0.98;
    content.dataset.zoomState = mode === "fit" ? "fit" : "zoomed";
    const pannable =
      stage.scrollWidth > stage.clientWidth + 1 || stage.scrollHeight > stage.clientHeight + 1;
    content.dataset.pannable = String(pannable);
    syncPullable();
  }

  /** Pulling down closes a fitted image; zoomed images and pinched pages keep native panning. */
  function syncPullable() {
    const pullable =
      kind === "image" &&
      mode === "fit" &&
      content.dataset.pannable === "false" &&
      (window.visualViewport?.scale ?? 1) < 1.01;
    stage.toggleAttribute("data-pullable", pullable);
  }

  function zoomIn() {
    const steps = getZoomSteps(currentFitScale);
    const next = steps.find((step) => step > currentScale * 1.04);
    if (next === undefined) return;
    mode = "manual";
    manualScale = next;
    renderScale(true);
  }

  function zoomOut() {
    const steps = getZoomSteps(currentFitScale);
    const prev = [...steps].reverse().find((step) => step < currentScale * 0.96);
    if (prev === undefined || Math.abs(prev - currentFitScale) < currentFitScale * 0.04) {
      mode = "fit";
      renderScale(true);
      return;
    }
    mode = "manual";
    manualScale = prev;
    renderScale(true);
  }

  function toggleFit() {
    if (mode === "fit") {
      mode = "manual";
      manualScale = currentScale >= 0.95 ? 1.5 : 1;
    } else {
      mode = "fit";
    }
    renderScale(true);
  }

  let pan: {
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
    moved: boolean;
  } | null = null;
  let suppressNextClick = false;
  let scrollbarClick = false;

  let pull: {
    pointerId: number;
    startX: number;
    startY: number;
    lastY: number;
    lastTime: number;
    speed: number;
    moved: boolean;
  } | null = null;

  function releasePull() {
    if (pull?.moved) springTo(content, "translate3d(0, 0, 0)");
    pull = null;
  }

  function movePull(event: PointerEvent) {
    if (!pull || event.pointerId !== pull.pointerId) return;
    if (!pull.moved) {
      const dx = Math.abs(event.clientX - pull.startX);
      const dy = event.clientY - pull.startY;
      if (Math.max(dx, Math.abs(dy)) < 8) return;
      if (dy <= dx) {
        pull = null;
        return;
      }
      // Count from here, or the image would jump by the distance it took to decide.
      pull.moved = true;
      pull.startY = event.clientY;
    }
    const elapsed = event.timeStamp - pull.lastTime;
    if (elapsed > 0) pull.speed = (event.clientY - pull.lastY) / elapsed;
    pull.lastY = event.clientY;
    pull.lastTime = event.timeStamp;
    placeAt(content, `translate3d(0, ${Math.max(0, event.clientY - pull.startY)}px, 0)`);
  }

  function endPull(event: PointerEvent) {
    if (!pull || event.pointerId !== pull.pointerId) return;
    if (pull.moved) skipNextClick();
    const flicked = pull.speed > PULL_CLOSE_PX_PER_MS && event.timeStamp - pull.lastTime < 80;
    const far = event.clientY - pull.startY > PULL_CLOSE_PX;
    if (event.type === "pointerup" && pull.moved && (far || flicked)) {
      pull = null;
      void requestClose();
    } else {
      releasePull();
    }
  }

  function skipNextClick() {
    suppressNextClick = true;
    requestAnimationFrame(() => {
      suppressNextClick = false;
    });
  }

  const onStagePointerDown = (event: PointerEvent) => {
    if (event.pointerType === "touch") {
      // A second finger means a pinch.
      if (!event.isPrimary) releasePull();
      else if (opened && !closing && stage.hasAttribute("data-pullable")) {
        pull = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          lastY: event.clientY,
          lastTime: event.timeStamp,
          speed: 0,
          moved: false,
        };
      }
    }
    if (
      event.target === stage &&
      (event.offsetX > stage.clientWidth || event.offsetY > stage.clientHeight)
    ) {
      scrollbarClick = true;
      return;
    }
    scrollbarClick = false;
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const pannable =
      stage.scrollWidth > stage.clientWidth + 1 || stage.scrollHeight > stage.clientHeight + 1;
    if (!pannable || !(event.target instanceof Node) || !content.contains(event.target)) return;
    pan = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: stage.scrollLeft,
      scrollTop: stage.scrollTop,
      moved: false,
    };
  };

  const onWindowPointerMove = (event: PointerEvent) => {
    movePull(event);
    if (!pan || event.pointerId !== pan.pointerId) return;
    const dx = event.clientX - pan.startX;
    const dy = event.clientY - pan.startY;
    if (!pan.moved && Math.hypot(dx, dy) > 4) {
      pan.moved = true;
      content.dataset.panning = "true";
    }
    if (pan.moved) {
      stage.scrollLeft = pan.scrollLeft - dx;
      stage.scrollTop = pan.scrollTop - dy;
    }
  };

  const onWindowPointerEnd = (event: PointerEvent) => {
    endPull(event);
    if (!pan || event.pointerId !== pan.pointerId) return;
    if (pan.moved) skipNextClick();
    delete content.dataset.panning;
    pan = null;
  };

  let svgObserver: MutationObserver | null = null;
  if (kind === "svg" && svgSourceContainer) {
    svgObserver = new MutationObserver(() => {
      const latest = svgSourceContainer.querySelector<SVGSVGElement>("svg");
      if (!latest) return;
      const { clone, width, height } = prepareSvgClone(latest);
      clone.classList.add("media-lightbox-media");
      mediaEl.replaceWith(clone);
      mediaEl = clone;
      getBaseSize = () => ({ width, height });
      renderScale(false);
    });
    svgObserver.observe(svgSourceContainer, { childList: true });
  }

  let closed = false;
  function cleanup() {
    if (closed) return;
    closed = true;
    svgObserver?.disconnect();
    window.removeEventListener("resize", onResize);
    window.removeEventListener("pointermove", onWindowPointerMove);
    window.removeEventListener("pointerup", onWindowPointerEnd);
    window.removeEventListener("pointercancel", onWindowPointerEnd);
    window.visualViewport?.removeEventListener("resize", syncPullable);
    if (activeLightbox?.close === close) activeLightbox = null;
    zoom?.cancel();
    dialog.remove();
    if (sourceImage) sourceImage.style.visibility = "";
    if (trigger?.isConnected) {
      trigger.focus({ preventScroll: true });
    }
  }

  function close() {
    dialog.close();
    // The close event arrives a frame late, which would leave a gap where the page image belongs.
    cleanup();
  }

  let zoom: MotionHandle | null = null;
  let opened = false;
  let closing = false;

  /** Images fly from and to their place on the page; anything else scales gently in place. */
  function playZoom(direction: "in" | "out"): MotionHandle {
    const flyer = kind === "image" ? mediaEl : content;
    const current = flyer.getBoundingClientRect();
    zoom?.cancel();
    placeAt(content, "");
    // The scrollport would clip media travelling past its edges.
    stage.style.overflow = "visible";
    const rest = flyer.getBoundingClientRect();

    const source = sourceImage?.getBoundingClientRect();
    const onPage = source !== undefined && isRectVisible(source, window.innerHeight);
    const away = boxTransform(rest, onPage ? source : shrink(direction === "in" ? rest : current));
    const handle = animateZoom(
      flyer,
      direction === "in" ? [away, boxTransform(rest, rest)] : [boxTransform(rest, current), away],
      direction,
      !onPage,
    );
    if (sourceImage && onPage) sourceImage.style.visibility = "hidden";
    return handle;
  }

  async function requestClose() {
    if (closing) return;
    closing = true;
    pull = null;
    delete dialog.dataset.visible;
    zoom = playZoom("out");
    await zoom.finished;
    close();
  }

  const onResize = () => {
    if (mode === "fit") renderScale(false);
  };

  zoomOutBtn.addEventListener("click", zoomOut);
  fitBtn.addEventListener("click", toggleFit);
  zoomInBtn.addEventListener("click", zoomIn);
  closeBtn.addEventListener("click", requestClose);
  stage.addEventListener("pointerdown", onStagePointerDown);
  content.addEventListener("dragstart", (event) => event.preventDefault());
  content.addEventListener("click", () => {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    toggleFit();
  });

  dialog.addEventListener("click", (event) => {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    if (scrollbarClick) {
      scrollbarClick = false;
      return;
    }
    if (
      event.target === stage &&
      (event.offsetX > stage.clientWidth || event.offsetY > stage.clientHeight)
    ) {
      return;
    }
    if (event.target === dialog || event.target === stage) void requestClose();
  });

  dialog.addEventListener("keydown", (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      zoomIn();
    } else if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      zoomOut();
    } else if (event.key === "0") {
      event.preventDefault();
      mode = "fit";
      renderScale(true);
    }
  });

  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    void requestClose();
  });
  dialog.addEventListener("close", cleanup);

  document.body.append(dialog);
  dialog.showModal();
  dialog.dataset.visible = "";
  activeLightbox = { root: ownerRoot, close };
  window.addEventListener("resize", onResize);
  window.addEventListener("pointermove", onWindowPointerMove);
  window.addEventListener("pointerup", onWindowPointerEnd);
  window.addEventListener("pointercancel", onWindowPointerEnd);
  window.visualViewport?.addEventListener("resize", syncPullable);

  if (mediaEl instanceof HTMLImageElement && !mediaEl.complete) {
    mediaEl.addEventListener("load", () => renderScale(false), { once: true });
  }
  renderScale(false);
  closeBtn.focus({ preventScroll: true });
  zoom = playZoom("in");
  void zoom.finished.then(() => {
    if (closing) return;
    stage.style.overflow = "";
    opened = true;
  });
}

export function openImageLightboxDialog(
  img: HTMLImageElement,
  options: LightboxOptions = {},
  ownerRoot: HTMLElement | null = null,
) {
  const clone = document.createElement("img");
  clone.src = img.currentSrc || img.src;
  clone.alt = img.alt;
  // The page image hides as this one takes its place, so it must paint in the same frame.
  clone.decoding = "sync";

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
    null,
    img,
  );
}

export function openSvgLightboxDialog(
  svg: SVGSVGElement,
  options: LightboxOptions = {},
  ownerRoot: HTMLElement | null = null,
) {
  const { clone, width, height } = prepareSvgClone(svg);
  const diagramContainer = svg.closest<HTMLElement>(".diagram");

  openDialog(
    "svg",
    clone,
    () => ({ width, height }),
    {
      ...options,
      trigger: options.trigger ?? diagramContainer,
    },
    ownerRoot,
    diagramContainer,
  );
}

export function closeLightboxForRoot(root: HTMLElement | null) {
  if (activeLightbox?.root === root) activeLightbox.close();
}
