import { type Locale, t } from "#shared/i18n/admin";
import type { RichNodeLabels } from "~/lib/editor/rich-nodes";

export const EDITOR_UI = {
  desk: "min-w-0 max-w-[1200px] mx-auto",
  actionButton:
    "px-2.5 py-[5px] min-h-11 text-[13.5px] md:px-3 md:py-1.5 md:min-h-9 md:text-[14px]",
  toolButton:
    "inline-flex flex-none items-center justify-center gap-1.5 rounded-control border border-transparent bg-paper text-ink px-2 py-1.5 min-w-[40px] min-h-[40px] md:min-w-[34px] md:min-h-[36px] font-sans font-ui-medium text-[14px] leading-[1.55] tracking-[0.02em] transition-[scale,color,background-color,border-color] duration-(--ink-fast) ease-ink hover:not-disabled:bg-inset active:not-disabled:scale-[0.985] aria-pressed:bg-inset aria-pressed:border-hairline aria-pressed:text-ink disabled:text-metadata disabled:bg-inset disabled:border-transparent",
  bubbleButton:
    "inline-flex flex-none items-center justify-center gap-1.5 rounded-control border border-transparent bg-paper text-ink px-2 py-1 min-w-[34px] min-h-[34px] font-sans font-ui-medium text-[14px] leading-[1.55] transition-[scale,color,background-color,border-color] duration-(--ink-fast) ease-ink hover:not-disabled:bg-inset active:not-disabled:scale-[0.985] aria-pressed:bg-inset aria-pressed:border-hairline aria-pressed:text-ink",
  meta: "text-metadata font-sans font-ui-regular text-[13px] leading-[1.65] tabular-nums tracking-normal",
  surfaceInset: "bg-inset border border-hairline rounded-control px-4 py-3.5",
  titleInput:
    "block w-full min-h-0 border-0 rounded-none p-0 bg-transparent disabled:bg-transparent focus:border-0 resize-none overflow-y-hidden text-ink font-serif font-reading-semibold text-[clamp(26px,5vw+7px,36px)] leading-[1.3] md:leading-[1.25] tracking-normal mb-3 [overflow-wrap:anywhere]",
  pageTitle:
    "font-serif font-reading-semibold text-[clamp(26px,5vw+7px,36px)] leading-[1.3] md:leading-[1.25] tracking-normal [overflow-wrap:anywhere]",
} as const;

function getRichNodeLabels(locale: Locale) {
  return {
    audioTitlePlaceholder: t(locale, "editorAudioTitle"),
    audioArtistPlaceholder: t(locale, "editorAudioArtist"),
    audioReplace: t(locale, "editorAudioReplace"),
    audioCover: t(locale, "editorAudioCover"),
    audioClearCover: t(locale, "editorAudioClearCover"),
    videoCaptionPlaceholder: t(locale, "editorVideoCaption"),
    videoPoster: t(locale, "editorVideoPoster"),
    videoClearPoster: t(locale, "editorVideoClearPoster"),
    videoReplace: t(locale, "editorVideoReplace"),
    detailsDefaultOpen: t(locale, "editorDetailsDefaultOpen"),
    detailsSummaryPlaceholder: t(locale, "editorDetailsSummary"),
    tabsAdd: t(locale, "editorTabsAdd"),
    tabsRenamePrompt: t(locale, "editorTabsRename"),
    tabsDelete: t(locale, "editorTabsDelete"),
    tabsMoveLeft: t(locale, "editorTabsMoveLeft"),
    tabsMoveRight: t(locale, "editorTabsMoveRight"),
    columnsTwo: t(locale, "editorColumnsTwo"),
    columnsThree: t(locale, "editorColumnsThree"),
    columnsSwap: t(locale, "editorColumnsSwap"),
  };
}

export function joinList(locale: Locale, parts: readonly string[]): string {
  return parts.join(locale === "zh-CN" ? "、" : ", ");
}

export function buildRichNodeLabels(locale: Locale): RichNodeLabels {
  return {
    ...getRichNodeLabels(locale),
    imageCaptionPlaceholder: t(locale, "editorImageCaption"),
    imageReplace: t(locale, "editorReplaceImage"),
    detailsTogglePreview: locale === "zh-CN" ? "切换预览" : "Toggle preview",
    tabsRename: t(locale, "editorRenameTab"),
    calloutVariantLabel: t(locale, "editorCalloutVariant"),
  };
}
