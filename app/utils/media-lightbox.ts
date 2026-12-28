import type { Locale } from "#shared/i18n";

export interface LightboxOptions {
  locale?: Locale;
  caption?: string;
  trigger?: HTMLElement | null;
}

export type MediaKind = "image" | "svg";

type DialogModule = typeof import("./media-lightbox-dialog");

let dialogModule: DialogModule | null = null;
let dialogLoader: Promise<DialogModule> | null = null;

function loadDialogModule(): Promise<DialogModule> {
  if (dialogModule) return Promise.resolve(dialogModule);
  dialogLoader ??= import("./media-lightbox-dialog")
    .then((mod) => {
      dialogModule = mod;
      return mod;
    })
    .catch((error) => {
      dialogLoader = null;
      throw error;
    });
  return dialogLoader;
}

export function isZoomableImage(img: HTMLImageElement): boolean {
  if (img.getAttribute("aria-hidden") === "true") return false;
  if (img.closest("a, button, .audio-card, .article-cover")) return false;
  return Boolean(img.currentSrc || img.src);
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
  return Math.max(0.01, Math.min(maxFit, raw));
}

export function openImageLightbox(
  img: HTMLImageElement,
  options: LightboxOptions = {},
  ownerRoot: HTMLElement | null = null,
) {
  void loadDialogModule().then((mod) => {
    if (!img.isConnected || (ownerRoot && !ownerRoot.isConnected)) return;
    mod.openImageLightboxDialog(img, options, ownerRoot);
  });
}

export function openSvgLightbox(
  svg: SVGSVGElement,
  options: LightboxOptions = {},
  ownerRoot: HTMLElement | null = null,
) {
  void loadDialogModule().then((mod) => {
    if (!svg.isConnected || (ownerRoot && !ownerRoot.isConnected)) return;
    mod.openSvgLightboxDialog(svg, options, ownerRoot);
  });
}

export function enhanceMediaLightbox(
  root: HTMLElement,
  options: { getLocale?: () => Locale } = {},
): () => void {
  for (const img of root.querySelectorAll<HTMLImageElement>("img")) {
    if (!isZoomableImage(img)) continue;
    if (!img.hasAttribute("tabindex")) img.tabIndex = 0;
    if (!img.hasAttribute("role")) img.setAttribute("role", "button");
  }

  const onClick = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const img = event.target.closest<HTMLImageElement>("img");
    if (!img || !root.contains(img) || !isZoomableImage(img)) return;
    openImageLightbox(img, { locale: options.getLocale?.(), trigger: img }, root);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (!(event.target instanceof HTMLImageElement)) return;
    if (!root.contains(event.target) || !isZoomableImage(event.target)) return;
    event.preventDefault();
    openImageLightbox(event.target, { locale: options.getLocale?.(), trigger: event.target }, root);
  };

  root.addEventListener("click", onClick);
  root.addEventListener("keydown", onKeyDown);
  return () => {
    root.removeEventListener("click", onClick);
    root.removeEventListener("keydown", onKeyDown);
    dialogModule?.closeLightboxForRoot(root);
  };
}
