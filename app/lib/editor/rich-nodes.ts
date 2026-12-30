import type { Editor } from "@tiptap/core";
import {
  PenriaAudio,
  PenriaColumn,
  PenriaColumns,
  PenriaDetails,
  PenriaDetailsContent,
  PenriaDetailsSummary,
  PenriaImage,
  PenriaTabPanel,
  PenriaTabs,
  PenriaVideo,
} from "#shared/editor/schema";
import { safeReference } from "#shared/schema";
import { activeTabKey, createActiveTabPlugin } from "./active-tab";

export interface RichMediaAsset {
  url: string;
  id: string;
  originalName: string;
  width?: number | null;
  height?: number | null;
}

export interface RichNodeLabels {
  audioTitlePlaceholder: string;
  audioArtistPlaceholder: string;
  audioReplace: string;
  audioCover: string;
  audioClearCover: string;
  videoCaptionPlaceholder: string;
  videoPoster: string;
  videoClearPoster: string;
  videoReplace: string;
  imageCaptionPlaceholder: string;
  imageReplace: string;
  detailsDefaultOpen: string;
  detailsSummaryPlaceholder: string;
  detailsTogglePreview: string;
  tabsAdd: string;
  tabsRenamePrompt: string;
  tabsRename: string;
  tabsDelete: string;
  tabsMoveLeft: string;
  tabsMoveRight: string;
  columnsTwo: string;
  columnsThree: string;
  columnsSwap: string;
  calloutVariantLabel: string;
}

export const DEFAULT_RICH_NODE_LABELS: RichNodeLabels = {
  audioTitlePlaceholder: "音频标题",
  audioArtistPlaceholder: "艺术家 / 备注（可选）",
  audioReplace: "替换音频",
  audioCover: "封面",
  audioClearCover: "移除封面",
  videoCaptionPlaceholder: "视频说明（可选）",
  videoPoster: "封面图",
  videoClearPoster: "移除封面",
  videoReplace: "替换视频",
  imageCaptionPlaceholder: "图片说明",
  imageReplace: "替换图片",
  detailsDefaultOpen: "默认展开",
  detailsSummaryPlaceholder: "折叠标题",
  detailsTogglePreview: "切换预览",
  tabsAdd: "添加标签页",
  tabsRenamePrompt: "标签页名称",
  tabsRename: "重命名选项卡",
  tabsDelete: "删除标签页",
  tabsMoveLeft: "左移",
  tabsMoveRight: "右移",
  columnsTwo: "2 栏",
  columnsThree: "3 栏",
  columnsSwap: "交换栏位",
  calloutVariantLabel: "提示框类型",
};

export interface RichNodeOptions {
  labels?: Partial<RichNodeLabels>;
  getLabels?: () => RichNodeLabels;
  subscribeUi?: (fn: () => void) => () => void;
  onPickMediaAsset?: (
    kind: "audio" | "video" | "image",
    onSelect: (asset: RichMediaAsset) => void,
  ) => void;
}

const INTERACTIVE_DESCENDANT = "input, button, select, textarea, audio, video";

export function isInteractiveNodeViewEvent(event: Event): boolean {
  const target = event.target;
  return target instanceof Element && Boolean(target.closest(INTERACTIVE_DESCENDANT));
}

const SVG_NS = "http://www.w3.org/2000/svg";

const LUCIDE_ICON_PATHS = {
  plus: ["M5 12h14", "M12 5v14"],
  pencil: [
    "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z",
    "m15 5 4 4",
  ],
  arrowLeft: ["m12 19-7-7 7-7", "M19 12H5"],
  arrowRight: ["M5 12h14", "m12 5 7 7-7 7"],
  x: ["M18 6 6 18", "m6 6 12 12"],
} as const;

function createLucideSvg(icon: keyof typeof LUCIDE_ICON_PATHS): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of LUCIDE_ICON_PATHS[icon]) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function exitContainerCommand(editor: Editor, containerName: string) {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === containerName) {
      const after = $from.after(d);
      return editor
        .chain()
        .insertContentAt(after, { type: "paragraph" })
        .setTextSelection(after + 1)
        .run();
    }
  }
  return false;
}

function createInteractiveImage(
  getLabels: () => RichNodeLabels,
  subscribeUi?: (fn: () => void) => () => void,
  pick?: RichNodeOptions["onPickMediaAsset"],
) {
  return PenriaImage.extend({
    selectable: true,
    draggable: true,
    parseHTML() {
      return [
        {
          tag: "figure",
          getAttrs: (element) => {
            if (!(element instanceof HTMLElement)) return false;
            const img = element.querySelector("img");
            const src = img?.getAttribute("src")?.trim() ?? "";
            if (!img || !src || !safeReference.safeParse(src).success) return false;
            const figcaption = element.querySelector("figcaption");
            const width = Number(img.getAttribute("width"));
            const height = Number(img.getAttribute("height"));
            const wp = Number(element.getAttribute("data-width-percent"));
            return {
              src,
              alt: img.getAttribute("alt") || null,
              name: img.getAttribute("alt") || null,
              caption: figcaption?.textContent?.trim() || null,
              widthPercent: wp === 50 || wp === 75 ? wp : null,
              width: Number.isInteger(width) && width > 0 ? width : null,
              height: Number.isInteger(height) && height > 0 ? height : null,
            };
          },
        },
        {
          tag: "img[src]",
          getAttrs: (element) => {
            if (!(element instanceof HTMLElement)) return false;
            const src = element.getAttribute("src")?.trim() ?? "";
            if (!src || !safeReference.safeParse(src).success) return false;
            const width = Number(element.getAttribute("width"));
            const height = Number(element.getAttribute("height"));
            return {
              src,
              alt: element.getAttribute("alt") || null,
              name: element.getAttribute("alt") || null,
              width: Number.isInteger(width) && width > 0 ? width : null,
              height: Number.isInteger(height) && height > 0 ? height : null,
            };
          },
        },
      ];
    },
    addCommands() {
      return {
        setImage:
          (attrs) =>
          ({ commands }) =>
            commands.insertContent({
              type: this.name,
              attrs: {
                src: attrs.src,
                alt: attrs.alt ?? attrs.name ?? null,
                name: attrs.name ?? attrs.alt ?? null,
                mediaId: attrs.mediaId ?? null,
                caption: attrs.caption ?? null,
                widthPercent: null,
                width: attrs.width ?? null,
                height: attrs.height ?? null,
              },
            }),
      };
    },
    addNodeView() {
      return ({ node, view, getPos, editor }) => {
        const dom = document.createElement("figure");
        dom.className = "editor-image article-figure";
        dom.setAttribute("data-media", "image");

        const bar = document.createElement("div");
        bar.className = "editor-node-bar";
        bar.contentEditable = "false";

        const widthGroup = document.createElement("div");
        widthGroup.className = "editor-node-actions";
        const widthButtons = ([50, 75, 100] as const).map((pct) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "editor-chip-btn";
          btn.textContent = `${pct}%`;
          btn.dataset.width = String(pct);
          return btn;
        });
        widthGroup.append(...widthButtons);

        const mediaGroup = document.createElement("div");
        mediaGroup.className = "editor-node-actions";

        const replaceBtn = document.createElement("button");
        replaceBtn.type = "button";
        replaceBtn.className = "editor-chip-btn";

        if (pick) mediaGroup.append(replaceBtn);
        bar.append(widthGroup, mediaGroup);

        const img = document.createElement("img");
        img.loading = "lazy";
        img.decoding = "async";
        img.draggable = false;

        const captionInput = document.createElement("input");
        captionInput.type = "text";
        captionInput.className = "editor-inline-input editor-image-caption";

        dom.append(bar, img, captionInput);

        let currentNode = node;
        const patchAttrs = (patch: Record<string, unknown>) => {
          if (!editor.isEditable) return;
          const pos = getPos();
          if (typeof pos !== "number") return;
          view.dispatch(
            view.state.tr.setNodeMarkup(pos, undefined, { ...currentNode.attrs, ...patch }),
          );
        };

        const syncUi = () => {
          const labels = getLabels();
          const disabled = !editor.isEditable;
          replaceBtn.textContent = labels.imageReplace;
          replaceBtn.disabled = disabled;
          captionInput.placeholder = labels.imageCaptionPlaceholder;
          captionInput.setAttribute("aria-label", labels.imageCaptionPlaceholder);
          captionInput.disabled = disabled;
          for (const btn of widthButtons) btn.disabled = disabled;
        };

        const sync = (nextNode: typeof node) => {
          if (nextNode.type !== currentNode.type) return false;
          currentNode = nextNode;
          const src = String(nextNode.attrs.src ?? "");
          if (img.getAttribute("src") !== src) img.src = src;
          img.alt = String(
            nextNode.attrs.alt ?? nextNode.attrs.caption ?? nextNode.attrs.name ?? "",
          );
          if (nextNode.attrs.width) img.setAttribute("width", String(nextNode.attrs.width));
          else img.removeAttribute("width");
          if (nextNode.attrs.height) img.setAttribute("height", String(nextNode.attrs.height));
          else img.removeAttribute("height");
          const wp = Number(nextNode.attrs.widthPercent ?? 100);
          if (wp === 50 || wp === 75) dom.setAttribute("data-width-percent", String(wp));
          else dom.removeAttribute("data-width-percent");
          for (const btn of widthButtons) {
            btn.setAttribute("aria-pressed", String(Number(btn.dataset.width) === wp));
          }
          const caption = String(nextNode.attrs.caption ?? "");
          if (document.activeElement !== captionInput) captionInput.value = caption;
          syncUi();
          return true;
        };

        for (const btn of widthButtons) {
          btn.addEventListener("click", () => {
            const pct = Number(btn.dataset.width);
            patchAttrs({ widthPercent: pct === 100 ? null : pct });
          });
        }

        const commitCaption = (trimValue: boolean) => {
          const raw = trimValue ? captionInput.value.trim() : captionInput.value;
          const caption = raw.trim() ? raw : null;
          patchAttrs({ caption, alt: caption || currentNode.attrs.name || null });
        };

        captionInput.addEventListener("input", () => commitCaption(false));
        captionInput.addEventListener("blur", () => {
          const trimmed = captionInput.value.trim();
          if (trimmed !== captionInput.value) {
            captionInput.value = trimmed;
            commitCaption(true);
          }
        });

        replaceBtn.addEventListener("click", () => {
          if (!editor.isEditable) return;
          pick?.("image", (asset) =>
            patchAttrs({
              src: asset.url,
              mediaId: asset.id,
              name: asset.originalName,
              alt: currentNode.attrs.caption || asset.originalName,
              width: asset.width ?? null,
              height: asset.height ?? null,
            }),
          );
        });

        const unsubscribe = subscribeUi?.(syncUi);
        sync(node);
        return {
          dom,
          update: sync,
          destroy: () => unsubscribe?.(),
          stopEvent: isInteractiveNodeViewEvent,
          ignoreMutation: () => true,
        };
      };
    },
  });
}

function createInteractiveAudio(
  getLabels: () => RichNodeLabels,
  subscribeUi?: (fn: () => void) => () => void,
  pick?: RichNodeOptions["onPickMediaAsset"],
) {
  return PenriaAudio.extend({
    selectable: true,
    draggable: true,
    addCommands() {
      return {
        setAudio:
          (attrs) =>
          ({ commands }) =>
            commands.insertContent({
              type: this.name,
              attrs: {
                src: attrs.src,
                name: attrs.name ?? attrs.title ?? null,
                mediaId: attrs.mediaId ?? null,
                title: attrs.title ?? attrs.name ?? null,
                artist: attrs.artist ?? null,
                cover: attrs.cover ?? null,
              },
            }),
      };
    },
    addNodeView() {
      return ({ node, view, getPos, editor }) => {
        const dom = document.createElement("figure");
        dom.className = "editor-audio audio-card";
        dom.setAttribute("data-media", "audio");

        const top = document.createElement("div");
        top.className = "editor-audio-head";
        top.contentEditable = "false";

        const coverImg = document.createElement("img");
        coverImg.className = "editor-audio-cover";
        coverImg.alt = "";

        const fields = document.createElement("div");
        fields.className = "editor-audio-fields";

        const titleInput = document.createElement("input");
        titleInput.type = "text";
        titleInput.className = "editor-inline-input is-title";

        const artistInput = document.createElement("input");
        artistInput.type = "text";
        artistInput.className = "editor-inline-input is-sub";

        fields.append(titleInput, artistInput);

        const actions = document.createElement("div");
        actions.className = "editor-node-actions";

        const coverBtn = document.createElement("button");
        coverBtn.type = "button";
        coverBtn.className = "editor-chip-btn";

        const replaceBtn = document.createElement("button");
        replaceBtn.type = "button";
        replaceBtn.className = "editor-chip-btn";

        if (pick) actions.append(coverBtn, replaceBtn);
        top.append(coverImg, fields, actions);

        const audio = document.createElement("audio");
        audio.controls = true;
        audio.preload = "metadata";
        audio.className = "editor-audio-player";

        dom.append(top, audio);

        let currentNode = node;
        const patchAttrs = (patch: Record<string, unknown>) => {
          if (!editor.isEditable) return;
          const pos = getPos();
          if (typeof pos !== "number") return;
          view.dispatch(
            view.state.tr.setNodeMarkup(pos, undefined, { ...currentNode.attrs, ...patch }),
          );
        };

        const syncUi = () => {
          const labels = getLabels();
          const disabled = !editor.isEditable;
          titleInput.placeholder = labels.audioTitlePlaceholder;
          titleInput.setAttribute("aria-label", labels.audioTitlePlaceholder);
          titleInput.disabled = disabled;
          artistInput.placeholder = labels.audioArtistPlaceholder;
          artistInput.setAttribute("aria-label", labels.audioArtistPlaceholder);
          artistInput.disabled = disabled;
          coverBtn.textContent = currentNode.attrs.cover
            ? labels.audioClearCover
            : labels.audioCover;
          coverBtn.disabled = disabled;
          replaceBtn.textContent = labels.audioReplace;
          replaceBtn.disabled = disabled;
        };

        const sync = (nextNode: typeof node) => {
          if (nextNode.type !== currentNode.type) return false;
          currentNode = nextNode;
          const src = String(nextNode.attrs.src ?? "");
          if (audio.getAttribute("src") !== src) audio.src = src;
          const title = String(nextNode.attrs.title ?? nextNode.attrs.name ?? "");
          if (document.activeElement !== titleInput) titleInput.value = title;
          const artist = String(nextNode.attrs.artist ?? "");
          if (document.activeElement !== artistInput) artistInput.value = artist;
          const cover = nextNode.attrs.cover ? String(nextNode.attrs.cover) : "";
          coverImg.hidden = !cover;
          if (cover && coverImg.getAttribute("src") !== cover) coverImg.src = cover;
          syncUi();
          return true;
        };

        titleInput.addEventListener("input", () => {
          const v = titleInput.value.trim() ? titleInput.value : null;
          patchAttrs({ title: v, name: v });
        });
        titleInput.addEventListener("blur", () => {
          const trimmed = titleInput.value.trim();
          if (trimmed !== titleInput.value) {
            titleInput.value = trimmed;
            patchAttrs({ title: trimmed || null, name: trimmed || null });
          }
        });
        artistInput.addEventListener("input", () => {
          const v = artistInput.value.trim() ? artistInput.value : null;
          patchAttrs({ artist: v });
        });
        artistInput.addEventListener("blur", () => {
          const trimmed = artistInput.value.trim();
          if (trimmed !== artistInput.value) {
            artistInput.value = trimmed;
            patchAttrs({ artist: trimmed || null });
          }
        });
        coverBtn.addEventListener("click", () => {
          if (!editor.isEditable) return;
          if (currentNode.attrs.cover) {
            patchAttrs({ cover: null });
          } else {
            pick?.("image", (asset) => patchAttrs({ cover: asset.url }));
          }
        });
        replaceBtn.addEventListener("click", () => {
          if (!editor.isEditable) return;
          pick?.("audio", (asset) =>
            patchAttrs({
              src: asset.url,
              mediaId: asset.id,
              name: currentNode.attrs.title || asset.originalName,
              title: currentNode.attrs.title || asset.originalName.replace(/\.[^.]+$/, ""),
            }),
          );
        });

        const unsubscribe = subscribeUi?.(syncUi);
        sync(node);
        return {
          dom,
          update: sync,
          destroy: () => unsubscribe?.(),
          stopEvent: isInteractiveNodeViewEvent,
          ignoreMutation: () => true,
        };
      };
    },
  });
}

function createInteractiveVideo(
  getLabels: () => RichNodeLabels,
  subscribeUi?: (fn: () => void) => () => void,
  pick?: RichNodeOptions["onPickMediaAsset"],
) {
  return PenriaVideo.extend({
    selectable: true,
    draggable: true,
    addCommands() {
      return {
        setVideo:
          (attrs) =>
          ({ commands }) =>
            commands.insertContent({
              type: this.name,
              attrs: {
                src: attrs.src,
                name: attrs.name ?? null,
                mediaId: attrs.mediaId ?? null,
                widthPercent: attrs.widthPercent ?? null,
                poster: attrs.poster ?? null,
                caption: attrs.caption ?? null,
              },
            }),
      };
    },
    addNodeView() {
      return ({ node, view, getPos, editor }) => {
        const dom = document.createElement("figure");
        dom.className = "editor-video article-figure article-video";
        dom.setAttribute("data-media", "video");

        const bar = document.createElement("div");
        bar.className = "editor-node-bar";
        bar.contentEditable = "false";

        const widthGroup = document.createElement("div");
        widthGroup.className = "editor-node-actions";
        const widthButtons = ([50, 75, 100] as const).map((pct) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "editor-chip-btn";
          btn.textContent = `${pct}%`;
          btn.dataset.width = String(pct);
          return btn;
        });
        widthGroup.append(...widthButtons);

        const mediaGroup = document.createElement("div");
        mediaGroup.className = "editor-node-actions";

        const posterBtn = document.createElement("button");
        posterBtn.type = "button";
        posterBtn.className = "editor-chip-btn";

        const replaceBtn = document.createElement("button");
        replaceBtn.type = "button";
        replaceBtn.className = "editor-chip-btn";

        if (pick) mediaGroup.append(posterBtn, replaceBtn);
        bar.append(widthGroup, mediaGroup);

        const video = document.createElement("video");
        video.controls = true;
        video.playsInline = true;
        video.preload = "metadata";

        const captionInput = document.createElement("input");
        captionInput.type = "text";
        captionInput.className = "editor-inline-input editor-video-caption";

        dom.append(bar, video, captionInput);

        let currentNode = node;
        const patchAttrs = (patch: Record<string, unknown>) => {
          if (!editor.isEditable) return;
          const pos = getPos();
          if (typeof pos !== "number") return;
          view.dispatch(
            view.state.tr.setNodeMarkup(pos, undefined, { ...currentNode.attrs, ...patch }),
          );
        };

        const syncUi = () => {
          const labels = getLabels();
          const disabled = !editor.isEditable;
          posterBtn.textContent = currentNode.attrs.poster
            ? labels.videoClearPoster
            : labels.videoPoster;
          posterBtn.disabled = disabled;
          replaceBtn.textContent = labels.videoReplace;
          replaceBtn.disabled = disabled;
          captionInput.placeholder = labels.videoCaptionPlaceholder;
          captionInput.setAttribute("aria-label", labels.videoCaptionPlaceholder);
          captionInput.disabled = disabled;
          for (const btn of widthButtons) btn.disabled = disabled;
        };

        const sync = (nextNode: typeof node) => {
          if (nextNode.type !== currentNode.type) return false;
          currentNode = nextNode;
          const src = String(nextNode.attrs.src ?? "");
          if (video.getAttribute("src") !== src) video.src = src;
          const poster = nextNode.attrs.poster ? String(nextNode.attrs.poster) : "";
          if (poster) video.poster = poster;
          else video.removeAttribute("poster");
          const wp = Number(nextNode.attrs.widthPercent ?? 100);
          if (wp === 50 || wp === 75) dom.setAttribute("data-width-percent", String(wp));
          else dom.removeAttribute("data-width-percent");
          for (const btn of widthButtons) {
            btn.setAttribute("aria-pressed", String(Number(btn.dataset.width) === wp));
          }
          const caption = String(nextNode.attrs.caption ?? "");
          if (document.activeElement !== captionInput) captionInput.value = caption;
          syncUi();
          return true;
        };

        for (const btn of widthButtons) {
          btn.addEventListener("click", () => {
            const pct = Number(btn.dataset.width);
            patchAttrs({ widthPercent: pct === 100 ? null : pct });
          });
        }
        captionInput.addEventListener("input", () => {
          const v = captionInput.value.trim() ? captionInput.value : null;
          patchAttrs({ caption: v });
        });
        captionInput.addEventListener("blur", () => {
          const trimmed = captionInput.value.trim();
          if (trimmed !== captionInput.value) {
            captionInput.value = trimmed;
            patchAttrs({ caption: trimmed || null });
          }
        });
        posterBtn.addEventListener("click", () => {
          if (!editor.isEditable) return;
          if (currentNode.attrs.poster) patchAttrs({ poster: null });
          else pick?.("image", (asset) => patchAttrs({ poster: asset.url }));
        });
        replaceBtn.addEventListener("click", () => {
          if (!editor.isEditable) return;
          pick?.("video", (asset) =>
            patchAttrs({
              src: asset.url,
              mediaId: asset.id,
              name: asset.originalName,
            }),
          );
        });

        const unsubscribe = subscribeUi?.(syncUi);
        sync(node);
        return {
          dom,
          update: sync,
          destroy: () => unsubscribe?.(),
          stopEvent: isInteractiveNodeViewEvent,
          ignoreMutation: () => true,
        };
      };
    },
  });
}

function createInteractiveDetails(
  getLabels: () => RichNodeLabels,
  subscribeUi?: (fn: () => void) => () => void,
) {
  return PenriaDetails.extend({
    addCommands() {
      return {
        setDetails:
          (attrs) =>
          ({ commands }) =>
            commands.insertContent({
              type: this.name,
              attrs: { open: Boolean(attrs?.open) },
              content: [
                {
                  type: "detailsSummary",
                  content: [
                    {
                      type: "text",
                      text: attrs?.summary || getLabels().detailsSummaryPlaceholder,
                    },
                  ],
                },
                {
                  type: "detailsContent",
                  content: [{ type: "paragraph" }],
                },
              ],
            }),
      };
    },
    addKeyboardShortcuts() {
      return {
        "Mod-Enter": () => {
          if (!this.editor.isActive(this.name)) return false;
          return exitContainerCommand(this.editor, this.name);
        },
      };
    },
    addNodeView() {
      return ({ node, view, getPos, editor }) => {
        const dom = document.createElement("div");
        dom.className = "editor-details";

        const controls = document.createElement("div");
        controls.className = "editor-details-bar";
        controls.contentEditable = "false";

        const toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        toggleBtn.className = "editor-details-toggle";

        const openFlagBtn = document.createElement("button");
        openFlagBtn.type = "button";
        openFlagBtn.className = "editor-chip-btn";

        controls.append(toggleBtn, openFlagBtn);

        const contentDOM = document.createElement("div");
        contentDOM.className = "editor-details-inner";

        dom.append(controls, contentDOM);

        let currentNode = node;
        let previewOpen = true;
        const syncPreview = () => {
          controls.setAttribute("data-preview-open", String(previewOpen));
          toggleBtn.setAttribute("aria-expanded", String(previewOpen));
        };

        const syncUi = () => {
          const labels = getLabels();
          toggleBtn.setAttribute("aria-label", labels.detailsTogglePreview);
          toggleBtn.title = labels.detailsTogglePreview;
          openFlagBtn.textContent = labels.detailsDefaultOpen;
          openFlagBtn.disabled = !editor.isEditable;
        };

        const sync = (nextNode: typeof node) => {
          if (nextNode.type !== currentNode.type) return false;
          currentNode = nextNode;
          openFlagBtn.setAttribute("aria-pressed", String(Boolean(nextNode.attrs.open)));
          syncUi();
          return true;
        };

        toggleBtn.addEventListener("click", () => {
          previewOpen = !previewOpen;
          syncPreview();
        });

        openFlagBtn.addEventListener("click", () => {
          if (!editor.isEditable) return;
          const pos = getPos();
          if (typeof pos !== "number") return;
          view.dispatch(
            view.state.tr.setNodeMarkup(pos, undefined, {
              ...currentNode.attrs,
              open: !currentNode.attrs.open,
            }),
          );
        });

        const unsubscribe = subscribeUi?.(syncUi);
        syncPreview();
        sync(node);
        return {
          dom,
          contentDOM,
          update: sync,
          destroy: () => unsubscribe?.(),
          stopEvent: (event) => controls.contains(event.target as globalThis.Node | null),
          ignoreMutation: (mutation) =>
            controls.contains(mutation.target as globalThis.Node | null),
        };
      };
    },
  });
}

const InteractiveDetailsSummary = PenriaDetailsSummary.extend({
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { $from } = this.editor.state.selection;
        if ($from.parent.type.name !== this.name) return false;
        const afterSummary = $from.after();
        return this.editor.commands.setTextSelection(afterSummary + 2);
      },
    };
  },
});

function createInteractiveTabs(
  getLabels: () => RichNodeLabels,
  subscribeUi?: (fn: () => void) => () => void,
) {
  return PenriaTabs.extend({
    addCommands() {
      return {
        setTabs:
          (tabLabels = ["Tab 1", "Tab 2"]) =>
          ({ commands }) => {
            const list = tabLabels.length > 0 ? tabLabels : ["Tab 1", "Tab 2"];
            return commands.insertContent({
              type: this.name,
              content: list.map((label) => ({
                type: "tabPanel",
                attrs: { label },
                content: [{ type: "paragraph" }],
              })),
            });
          },
      };
    },
    addKeyboardShortcuts() {
      return {
        "Mod-Enter": () => {
          if (!this.editor.isActive(this.name)) return false;
          return exitContainerCommand(this.editor, this.name);
        },
      };
    },
    addProseMirrorPlugins() {
      return [createActiveTabPlugin()];
    },
    addNodeView() {
      return ({ node, decorations, view, getPos, editor }) => {
        const dom = document.createElement("div");
        dom.className = "editor-tabs article-tabs";
        dom.setAttribute("data-tabs-ready", "");

        const bar = document.createElement("div");
        bar.className = "tabs-bar editor-tabs-bar";
        bar.contentEditable = "false";

        const list = document.createElement("div");
        list.className = "tabs-list";
        list.setAttribute("role", "tablist");

        const actions = document.createElement("div");
        actions.className = "editor-node-actions";

        const addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "editor-chip-btn";
        addBtn.append(createLucideSvg("plus"));

        const renameBtn = document.createElement("button");
        renameBtn.type = "button";
        renameBtn.className = "editor-chip-btn";
        renameBtn.append(createLucideSvg("pencil"));

        const leftBtn = document.createElement("button");
        leftBtn.type = "button";
        leftBtn.className = "editor-chip-btn";
        leftBtn.append(createLucideSvg("arrowLeft"));

        const rightBtn = document.createElement("button");
        rightBtn.type = "button";
        rightBtn.className = "editor-chip-btn";
        rightBtn.append(createLucideSvg("arrowRight"));

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "editor-chip-btn";
        delBtn.append(createLucideSvg("x"));

        actions.append(addBtn, renameBtn, leftBtn, rightBtn, delBtn);
        bar.append(list, actions);

        const contentDOM = document.createElement("div");
        contentDOM.className = "editor-tabs-panels";

        dom.append(bar, contentDOM);

        // Tiptap first renders before plugins exist, hence without decorations.
        const readActiveIndex = (nextDecorations: typeof decorations): number =>
          nextDecorations.find(({ spec }) => spec.activeIndex !== undefined)?.spec.activeIndex ?? 0;

        let currentNode = node;
        let activeIndex = readActiveIndex(decorations);
        let renamingIndex: number | null = null;

        const childOffset = (index: number) => {
          let offset = 1;
          for (let i = 0; i < index; i++) offset += currentNode.child(i).nodeSize;
          return offset;
        };

        const syncActionButtons = () => {
          const labels = getLabels();
          const locked = !editor.isEditable;
          addBtn.title = labels.tabsAdd;
          addBtn.setAttribute("aria-label", labels.tabsAdd);
          addBtn.disabled = locked;
          renameBtn.title = labels.tabsRename;
          renameBtn.setAttribute("aria-label", labels.tabsRename);
          renameBtn.disabled = locked;
          leftBtn.title = labels.tabsMoveLeft;
          leftBtn.setAttribute("aria-label", labels.tabsMoveLeft);
          leftBtn.disabled = locked || activeIndex <= 0;
          rightBtn.title = labels.tabsMoveRight;
          rightBtn.setAttribute("aria-label", labels.tabsMoveRight);
          rightBtn.disabled = locked || activeIndex >= currentNode.childCount - 1;
          delBtn.title = labels.tabsDelete;
          delBtn.setAttribute("aria-label", labels.tabsDelete);
          delBtn.disabled = locked || currentNode.childCount <= 1;
        };

        const activate = (index: number) => {
          const pos = getPos();
          if (typeof pos !== "number") return;
          view.dispatch(view.state.tr.setMeta(activeTabKey, pos + childOffset(index)));
        };

        const syncActiveTab = () => {
          const btns = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
          for (const btn of btns) {
            const idx = Number(btn.dataset.tabIndex);
            const selected = idx === activeIndex;
            btn.setAttribute("aria-selected", String(selected));
            btn.tabIndex = selected ? 0 : -1;
          }
          syncActionButtons();
        };

        const focusTab = (index: number) => {
          const target = list.querySelector<HTMLButtonElement>(
            `[role="tab"][data-tab-index="${index}"]`,
          );
          target?.focus();
        };

        const startRename = (index: number) => {
          if (!editor.isEditable || index < 0 || index >= currentNode.childCount) return;
          activate(index);
          renamingIndex = index;
          renderHeader();
          const input = list.querySelector<HTMLInputElement>(".editor-tab-rename-input");
          input?.focus();
          input?.select();
        };

        const commitRename = (index: number, nextRaw: string, restoreFocus: boolean) => {
          if (renamingIndex !== index) return;
          renamingIndex = null;
          const panel = index < currentNode.childCount ? currentNode.child(index) : null;
          const current = panel ? String(panel.attrs.label || `Tab ${index + 1}`) : "";
          const next = nextRaw.trim();
          if (panel && next && next !== current && editor.isEditable) {
            const pos = getPos();
            if (typeof pos === "number") {
              const panelPos = pos + childOffset(index);
              view.dispatch(
                view.state.tr.setNodeMarkup(panelPos, undefined, {
                  ...panel.attrs,
                  label: next,
                }),
              );
              if (restoreFocus) queueMicrotask(() => focusTab(index));
              return;
            }
          }
          renderHeader();
          if (restoreFocus) focusTab(index);
        };

        const renderHeader = () => {
          const labels = getLabels();
          list.innerHTML = "";
          for (let i = 0; i < currentNode.childCount; i++) {
            const panel = currentNode.child(i);
            const labelText = String(panel.attrs.label || `Tab ${i + 1}`);
            if (renamingIndex === i) {
              const input = document.createElement("input");
              input.type = "text";
              input.className = "editor-tab-rename-input";
              input.value = labelText;
              input.setAttribute("aria-label", labels.tabsRename);
              let cancelled = false;
              input.addEventListener("keydown", (event) => {
                if (event.isComposing) return;
                if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
                  commitRename(i, input.value, false);
                  return;
                }
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitRename(i, input.value, true);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  cancelled = true;
                  renamingIndex = null;
                  renderHeader();
                  focusTab(i);
                }
              });
              input.addEventListener("blur", () => {
                if (!cancelled) commitRename(i, input.value, false);
              });
              list.append(input);
              continue;
            }

            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "tab-btn";
            btn.setAttribute("role", "tab");
            btn.dataset.tabIndex = String(i);
            btn.textContent = labelText;
            btn.addEventListener("click", () => activate(i));
            btn.addEventListener("dblclick", () => startRename(i));
            list.append(btn);
          }
          syncActiveTab();
        };

        list.addEventListener("keydown", (event) => {
          if (renamingIndex !== null) return;
          const count = currentNode.childCount;
          if (count <= 1) return;
          let nextIdx: number | null = null;
          if (event.key === "ArrowRight") nextIdx = (activeIndex + 1) % count;
          else if (event.key === "ArrowLeft") nextIdx = (activeIndex - 1 + count) % count;
          else if (event.key === "Home") nextIdx = 0;
          else if (event.key === "End") nextIdx = count - 1;
          if (nextIdx === null) return;
          event.preventDefault();
          activate(nextIdx);
          focusTab(nextIdx);
        });

        addBtn.addEventListener("click", () => {
          if (!editor.isEditable) return;
          const pos = getPos();
          if (typeof pos !== "number") return;
          const nextIdx = currentNode.childCount;
          const panelType = view.state.schema.nodes.tabPanel;
          const paraType = view.state.schema.nodes.paragraph;
          if (!panelType || !paraType) return;
          const newPanel = panelType.create({ label: `Tab ${nextIdx + 1}` }, paraType.create());
          const insertPos = pos + currentNode.nodeSize - 1;
          renamingIndex = null;
          view.dispatch(view.state.tr.insert(insertPos, newPanel).setMeta(activeTabKey, insertPos));
        });

        renameBtn.addEventListener("click", () => {
          if (renamingIndex !== null) {
            const input = list.querySelector<HTMLInputElement>(".editor-tab-rename-input");
            if (input) commitRename(renamingIndex, input.value, true);
            return;
          }
          startRename(activeIndex);
        });

        const moveActive = (step: -1 | 1) => {
          if (!editor.isEditable) return;
          const pos = getPos();
          if (typeof pos !== "number") return;
          const leftIndex = Math.min(activeIndex, activeIndex + step);
          const left = currentNode.child(leftIndex);
          const right = currentNode.child(leftIndex + 1);
          const from = pos + childOffset(leftIndex);
          renamingIndex = null;
          view.dispatch(
            view.state.tr
              .replaceWith(from, from + left.nodeSize + right.nodeSize, [right, left])
              .setMeta(activeTabKey, step === 1 ? from + right.nodeSize : from),
          );
        };

        leftBtn.addEventListener("click", () => moveActive(-1));
        rightBtn.addEventListener("click", () => moveActive(1));

        delBtn.addEventListener("click", () => {
          if (!editor.isEditable || currentNode.childCount <= 1) return;
          const pos = getPos();
          if (typeof pos !== "number") return;
          const from = pos + childOffset(activeIndex);
          const to = from + currentNode.child(activeIndex).nodeSize;
          const nextActive = pos + childOffset(Math.max(0, activeIndex - 1));
          renamingIndex = null;
          view.dispatch(view.state.tr.delete(from, to).setMeta(activeTabKey, nextActive));
        });

        const syncUi = () => {
          if (!editor.isEditable && renamingIndex !== null) {
            renamingIndex = null;
            renderHeader();
            return;
          }
          syncActionButtons();
          const input = list.querySelector<HTMLInputElement>(".editor-tab-rename-input");
          if (input) input.setAttribute("aria-label", getLabels().tabsRename);
        };

        const sync = (nextNode: typeof node, nextDecorations: typeof decorations) => {
          if (nextNode.type !== currentNode.type) return false;
          activeIndex = readActiveIndex(nextDecorations);
          if (nextNode === currentNode) {
            syncActiveTab();
            return true;
          }
          currentNode = nextNode;
          if (renamingIndex !== null && renamingIndex >= currentNode.childCount) {
            renamingIndex = null;
          }
          renderHeader();
          return true;
        };

        const unsubscribe = subscribeUi?.(syncUi);
        renderHeader();
        return {
          dom,
          contentDOM,
          update: sync,
          destroy: () => unsubscribe?.(),
          stopEvent: (event) => bar.contains(event.target as globalThis.Node | null),
          ignoreMutation: (mutation) => bar.contains(mutation.target as globalThis.Node | null),
        };
      };
    },
  });
}

function createInteractiveColumns(
  getLabels: () => RichNodeLabels,
  subscribeUi?: (fn: () => void) => () => void,
) {
  return PenriaColumns.extend({
    addCommands() {
      return {
        setColumns:
          (cols = 2) =>
          ({ commands }) => {
            const count = cols === 3 ? 3 : 2;
            return commands.insertContent({
              type: this.name,
              attrs: { cols: count },
              content: Array.from({ length: count }, () => ({
                type: "column",
                content: [{ type: "paragraph" }],
              })),
            });
          },
      };
    },
    addKeyboardShortcuts() {
      return {
        "Mod-Enter": () => {
          if (!this.editor.isActive(this.name)) return false;
          return exitContainerCommand(this.editor, this.name);
        },
      };
    },
    addNodeView() {
      return ({ node, view, getPos, editor }) => {
        const dom = document.createElement("div");
        dom.className = "editor-columns article-columns";

        const bar = document.createElement("div");
        bar.className = "editor-node-bar";
        bar.contentEditable = "false";

        const group = document.createElement("div");
        group.className = "editor-node-actions";

        const btn2 = document.createElement("button");
        btn2.type = "button";
        btn2.className = "editor-chip-btn";

        const btn3 = document.createElement("button");
        btn3.type = "button";
        btn3.className = "editor-chip-btn";

        const swapBtn = document.createElement("button");
        swapBtn.type = "button";
        swapBtn.className = "editor-chip-btn";

        group.append(btn2, btn3, swapBtn);
        bar.append(group);

        const contentDOM = document.createElement("div");
        contentDOM.className = "columns-grid";

        dom.append(bar, contentDOM);

        let currentNode = node;

        const syncUi = () => {
          const labels = getLabels();
          const locked = !editor.isEditable;
          btn2.textContent = labels.columnsTwo;
          btn2.disabled = locked;
          btn3.textContent = labels.columnsThree;
          btn3.disabled = locked;
          swapBtn.textContent = labels.columnsSwap;
          swapBtn.disabled = locked;
        };

        const setColumnCount = (target: 2 | 3) => {
          if (!editor.isEditable || currentNode.attrs.cols === target) return;
          const pos = getPos();
          if (typeof pos !== "number") return;
          const colType = view.state.schema.nodes.column;
          const paraType = view.state.schema.nodes.paragraph;
          if (!colType || !paraType) return;

          let nextCols: ReturnType<typeof colType.create>[];
          if (target === 3) {
            nextCols = [
              currentNode.child(0),
              currentNode.child(1),
              colType.create(null, paraType.create()),
            ];
          } else {
            // Merge column 3's blocks into column 2 in one undoable transaction
            const col2 = currentNode.child(1);
            const col3 = currentNode.child(2);
            const merged = col2.content.append(col3.content);
            nextCols = [currentNode.child(0), colType.create(null, merged)];
          }
          const replacement = currentNode.type.create({ cols: target }, nextCols);
          view.dispatch(view.state.tr.replaceWith(pos, pos + currentNode.nodeSize, replacement));
        };

        btn2.addEventListener("click", () => setColumnCount(2));
        btn3.addEventListener("click", () => setColumnCount(3));
        swapBtn.addEventListener("click", () => {
          if (!editor.isEditable) return;
          const pos = getPos();
          if (typeof pos !== "number") return;
          const reversed = Array.from({ length: currentNode.childCount }, (_, idx) =>
            currentNode.child(currentNode.childCount - 1 - idx),
          );
          const replacement = currentNode.type.create(currentNode.attrs, reversed);
          view.dispatch(view.state.tr.replaceWith(pos, pos + currentNode.nodeSize, replacement));
        });

        const sync = (nextNode: typeof node) => {
          if (nextNode.type !== currentNode.type) return false;
          currentNode = nextNode;
          const cols = nextNode.attrs.cols === 3 ? 3 : 2;
          contentDOM.setAttribute("data-cols", String(cols));
          btn2.setAttribute("aria-pressed", String(cols === 2));
          btn3.setAttribute("aria-pressed", String(cols === 3));
          syncUi();
          return true;
        };

        const unsubscribe = subscribeUi?.(syncUi);
        sync(node);
        return {
          dom,
          contentDOM,
          update: sync,
          destroy: () => unsubscribe?.(),
          stopEvent: (event) => bar.contains(event.target as globalThis.Node | null),
          ignoreMutation: (mutation) => bar.contains(mutation.target as globalThis.Node | null),
        };
      };
    },
  });
}

export function createRichNodeExtensions(options: RichNodeOptions = {}) {
  const staticLabels = { ...DEFAULT_RICH_NODE_LABELS, ...options.labels };
  const getLabels = options.getLabels ?? (() => staticLabels);
  return [
    createInteractiveImage(getLabels, options.subscribeUi, options.onPickMediaAsset),
    createInteractiveVideo(getLabels, options.subscribeUi, options.onPickMediaAsset),
    createInteractiveAudio(getLabels, options.subscribeUi, options.onPickMediaAsset),
    createInteractiveDetails(getLabels, options.subscribeUi),
    InteractiveDetailsSummary,
    PenriaDetailsContent,
    createInteractiveTabs(getLabels, options.subscribeUi),
    PenriaTabPanel,
    createInteractiveColumns(getLabels, options.subscribeUi),
    PenriaColumn,
  ];
}
