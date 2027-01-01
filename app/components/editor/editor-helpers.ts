import { type Locale, t } from "#shared/i18n/admin";
import type { RichNodeLabels } from "~/lib/editor/rich-nodes";

export const EDITOR_UI = {
  desk: "min-w-0 max-w-[1200px] mx-auto",
  titleInput:
    "block w-full min-h-0 border-0 rounded-none p-0 bg-transparent disabled:bg-transparent focus:border-0 resize-none overflow-y-hidden text-ink font-serif font-reading-semibold text-heading-page! leading-[1.3] md:leading-[1.25] tracking-normal mb-3 [overflow-wrap:anywhere]",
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
