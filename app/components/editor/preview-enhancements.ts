import { type Locale, t } from "#shared/i18n/admin";
import { copyText } from "~/utils/copy";
import { enhanceDiagrams } from "~/utils/diagrams";
import { copyToClipboard } from "~/utils/format";
import { enhanceMediaLightbox } from "~/utils/media-lightbox";
import { enhanceRichBlocks } from "~/utils/rich-blocks";

export function attachPreviewEnhancements(root: HTMLElement, getLocale: () => Locale): () => void {
  const locale = getLocale();
  const main = document.getElementById("main");
  if (main) {
    main.dataset.copied = t(locale, "copied");
    main.dataset.copyFailed = t(locale, "copyFailed");
  }

  for (const button of root.querySelectorAll<HTMLButtonElement>("[data-copy-code]")) {
    button.textContent = t(locale, "copyCode");
    button.onclick = () => {
      const codeText = button.closest("figure")?.querySelector("pre")?.textContent ?? "";
      const activeLocale = getLocale();
      if (document.getElementById("main")) {
        void copyText(button, codeText);
      } else {
        void copyToClipboard(codeText).then((ok) => {
          const prev = button.textContent;
          button.textContent = t(activeLocale, ok ? "copied" : "copyFailed");
          setTimeout(() => {
            button.textContent = prev;
          }, 1800);
        });
      }
    };
  }

  const cleanupRich = enhanceRichBlocks(root, { getLocale });
  const cleanupDiagrams = enhanceDiagrams(root, { getLocale });
  const cleanupLightbox = enhanceMediaLightbox(root, { getLocale });
  return () => {
    cleanupRich?.();
    cleanupDiagrams?.();
    cleanupLightbox();
  };
}
