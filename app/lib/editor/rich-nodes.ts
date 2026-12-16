import type { Editor } from "@tiptap/core";
import {
  PenriaAudio,
  PenriaColumn,
  PenriaColumns,
  PenriaDetails,
  PenriaDetailsContent,
  PenriaDetailsSummary,
  PenriaTabPanel,
  PenriaTabs,
  PenriaVideo,
} from "#shared/editor/schema";

export interface RichMediaAsset {
  url: string;
  id: string;
  originalName: string;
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
  detailsDefaultOpen: string;
  detailsSummaryPlaceholder: string;
  tabsAdd: string;
  tabsRenamePrompt: string;
  tabsDelete: string;
  tabsMoveLeft: string;
  tabsMoveRight: string;
  columnsTwo: string;
  columnsThree: string;
  columnsSwap: string;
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
  detailsDefaultOpen: "默认展开",
  detailsSummaryPlaceholder: "折叠标题",
  tabsAdd: "添加标签页",
  tabsRenamePrompt: "标签页名称",
  tabsDelete: "删除标签页",
  tabsMoveLeft: "左移",
  tabsMoveRight: "右移",
  columnsTwo: "2 栏",
  columnsThree: "3 栏",
  columnsSwap: "交换栏位",
};

export interface RichNodeOptions {
  labels?: Partial<RichNodeLabels>;
  onPickMediaAsset?: (
    kind: "audio" | "video" | "image",
    onSelect: (asset: RichMediaAsset) => void,
  ) => void;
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

function createInteractiveAudio(
  labels: RichNodeLabels,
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
      return ({ node, view, getPos }) => {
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
        titleInput.placeholder = labels.audioTitlePlaceholder;

        const artistInput = document.createElement("input");
        artistInput.type = "text";
        artistInput.className = "editor-inline-input is-sub";
        artistInput.placeholder = labels.audioArtistPlaceholder;

        fields.append(titleInput, artistInput);

        const actions = document.createElement("div");
        actions.className = "editor-node-actions";

        const coverBtn = document.createElement("button");
        coverBtn.type = "button";
        coverBtn.className = "editor-chip-btn";

        const replaceBtn = document.createElement("button");
        replaceBtn.type = "button";
        replaceBtn.className = "editor-chip-btn";
        replaceBtn.textContent = labels.audioReplace;

        if (pick) actions.append(coverBtn, replaceBtn);
        top.append(coverImg, fields, actions);

        const audio = document.createElement("audio");
        audio.controls = true;
        audio.preload = "metadata";
        audio.className = "editor-audio-player";

        dom.append(top, audio);

        let currentNode = node;
        const patchAttrs = (patch: Record<string, unknown>) => {
          const pos = getPos();
          if (typeof pos !== "number") return;
          view.dispatch(
            view.state.tr.setNodeMarkup(pos, undefined, { ...currentNode.attrs, ...patch }),
          );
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
          coverBtn.textContent = cover ? labels.audioClearCover : labels.audioCover;
          return true;
        };

        titleInput.addEventListener("change", () => {
          const v = titleInput.value.trim() || null;
          patchAttrs({ title: v, name: v });
        });
        artistInput.addEventListener("change", () => {
          patchAttrs({ artist: artistInput.value.trim() || null });
        });
        coverBtn.addEventListener("click", () => {
          if (currentNode.attrs.cover) {
            patchAttrs({ cover: null });
          } else {
            pick?.("image", (asset) => patchAttrs({ cover: asset.url }));
          }
        });
        replaceBtn.addEventListener("click", () => {
          pick?.("audio", (asset) =>
            patchAttrs({
              src: asset.url,
              mediaId: asset.id,
              name: currentNode.attrs.title || asset.originalName,
              title: currentNode.attrs.title || asset.originalName.replace(/\.[^.]+$/, ""),
            }),
          );
        });

        sync(node);
        return {
          dom,
          update: sync,
          stopEvent: (event) => dom.contains(event.target as globalThis.Node | null),
          ignoreMutation: () => true,
        };
      };
    },
  });
}

function createInteractiveVideo(
  labels: RichNodeLabels,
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
      return ({ node, view, getPos }) => {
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
        replaceBtn.textContent = labels.videoReplace;

        if (pick) mediaGroup.append(posterBtn, replaceBtn);
        bar.append(widthGroup, mediaGroup);

        const video = document.createElement("video");
        video.controls = true;
        video.playsInline = true;
        video.preload = "metadata";

        const captionInput = document.createElement("input");
        captionInput.type = "text";
        captionInput.className = "editor-inline-input editor-video-caption";
        captionInput.placeholder = labels.videoCaptionPlaceholder;

        dom.append(bar, video, captionInput);

        let currentNode = node;
        const patchAttrs = (patch: Record<string, unknown>) => {
          const pos = getPos();
          if (typeof pos !== "number") return;
          view.dispatch(
            view.state.tr.setNodeMarkup(pos, undefined, { ...currentNode.attrs, ...patch }),
          );
        };

        const sync = (nextNode: typeof node) => {
          if (nextNode.type !== currentNode.type) return false;
          currentNode = nextNode;
          const src = String(nextNode.attrs.src ?? "");
          if (video.getAttribute("src") !== src) video.src = src;
          const poster = nextNode.attrs.poster ? String(nextNode.attrs.poster) : "";
          if (poster) video.poster = poster;
          else video.removeAttribute("poster");
          posterBtn.textContent = poster ? labels.videoClearPoster : labels.videoPoster;
          const wp = Number(nextNode.attrs.widthPercent ?? 100);
          if (wp === 50 || wp === 75) dom.setAttribute("data-width-percent", String(wp));
          else dom.removeAttribute("data-width-percent");
          for (const btn of widthButtons) {
            btn.setAttribute("aria-pressed", String(Number(btn.dataset.width) === wp));
          }
          const caption = String(nextNode.attrs.caption ?? "");
          if (document.activeElement !== captionInput) captionInput.value = caption;
          return true;
        };

        for (const btn of widthButtons) {
          btn.addEventListener("click", () => {
            const pct = Number(btn.dataset.width);
            patchAttrs({ widthPercent: pct === 100 ? null : pct });
          });
        }
        captionInput.addEventListener("change", () => {
          patchAttrs({ caption: captionInput.value.trim() || null });
        });
        posterBtn.addEventListener("click", () => {
          if (currentNode.attrs.poster) patchAttrs({ poster: null });
          else pick?.("image", (asset) => patchAttrs({ poster: asset.url }));
        });
        replaceBtn.addEventListener("click", () => {
          pick?.("video", (asset) =>
            patchAttrs({
              src: asset.url,
              mediaId: asset.id,
              name: asset.originalName,
            }),
          );
        });

        sync(node);
        return {
          dom,
          update: sync,
          stopEvent: (event) => dom.contains(event.target as globalThis.Node | null),
          ignoreMutation: () => true,
        };
      };
    },
  });
}

function createInteractiveDetails(labels: RichNodeLabels) {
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
                    { type: "text", text: attrs?.summary || labels.detailsSummaryPlaceholder },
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
      return ({ node, view, getPos }) => {
        const dom = document.createElement("div");
        dom.className = "editor-details";

        const controls = document.createElement("div");
        controls.className = "editor-details-bar";
        controls.contentEditable = "false";

        const toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        toggleBtn.className = "editor-details-toggle";
        toggleBtn.setAttribute("aria-label", "Toggle preview");

        const openFlagBtn = document.createElement("button");
        openFlagBtn.type = "button";
        openFlagBtn.className = "editor-chip-btn";
        openFlagBtn.textContent = labels.detailsDefaultOpen;

        controls.append(toggleBtn, openFlagBtn);

        const contentDOM = document.createElement("div");
        contentDOM.className = "editor-details-inner";

        dom.append(controls, contentDOM);

        let currentNode = node;
        let previewOpen = true;
        const syncPreview = () => {
          dom.setAttribute("data-preview-open", String(previewOpen));
          toggleBtn.setAttribute("aria-expanded", String(previewOpen));
        };

        const sync = (nextNode: typeof node) => {
          if (nextNode.type !== currentNode.type) return false;
          currentNode = nextNode;
          openFlagBtn.setAttribute("aria-pressed", String(Boolean(nextNode.attrs.open)));
          return true;
        };

        toggleBtn.addEventListener("click", () => {
          previewOpen = !previewOpen;
          syncPreview();
        });

        openFlagBtn.addEventListener("click", () => {
          const pos = getPos();
          if (typeof pos !== "number") return;
          view.dispatch(
            view.state.tr.setNodeMarkup(pos, undefined, {
              ...currentNode.attrs,
              open: !currentNode.attrs.open,
            }),
          );
        });

        syncPreview();
        sync(node);
        return {
          dom,
          contentDOM,
          update: sync,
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

function createInteractiveTabs(labels: RichNodeLabels) {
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
    addNodeView() {
      return ({ node, view, getPos }) => {
        const dom = document.createElement("div");
        dom.className = "editor-tabs article-tabs";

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
        addBtn.textContent = "+";
        addBtn.title = labels.tabsAdd;
        addBtn.setAttribute("aria-label", labels.tabsAdd);

        const leftBtn = document.createElement("button");
        leftBtn.type = "button";
        leftBtn.className = "editor-chip-btn";
        leftBtn.textContent = "←";
        leftBtn.title = labels.tabsMoveLeft;
        leftBtn.setAttribute("aria-label", labels.tabsMoveLeft);

        const rightBtn = document.createElement("button");
        rightBtn.type = "button";
        rightBtn.className = "editor-chip-btn";
        rightBtn.textContent = "→";
        rightBtn.title = labels.tabsMoveRight;
        rightBtn.setAttribute("aria-label", labels.tabsMoveRight);

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "editor-chip-btn";
        delBtn.textContent = "×";
        delBtn.title = labels.tabsDelete;
        delBtn.setAttribute("aria-label", labels.tabsDelete);

        actions.append(addBtn, leftBtn, rightBtn, delBtn);
        bar.append(list, actions);

        const contentDOM = document.createElement("div");
        contentDOM.className = "editor-tabs-panels";

        dom.append(bar, contentDOM);

        let currentNode = node;
        let activeIndex = 0;

        const childOffset = (index: number) => {
          let offset = 1;
          for (let i = 0; i < index; i++) offset += currentNode.child(i).nodeSize;
          return offset;
        };

        const applyActivePanel = () => {
          const panels = [...contentDOM.children];
          for (let i = 0; i < panels.length; i++) {
            panels[i]!.setAttribute("data-active", String(i === activeIndex));
          }
          const btns = [...list.children];
          for (let i = 0; i < btns.length; i++) {
            btns[i]!.setAttribute("aria-selected", String(i === activeIndex));
          }
          leftBtn.disabled = activeIndex <= 0;
          rightBtn.disabled = activeIndex >= currentNode.childCount - 1;
          delBtn.disabled = currentNode.childCount <= 1;
        };

        const renderHeader = () => {
          list.innerHTML = "";
          for (let i = 0; i < currentNode.childCount; i++) {
            const panel = currentNode.child(i);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "tab-btn";
            btn.setAttribute("role", "tab");
            btn.textContent = String(panel.attrs.label || `Tab ${i + 1}`);
            btn.title = labels.tabsRenamePrompt;
            btn.addEventListener("click", () => {
              activeIndex = i;
              applyActivePanel();
            });
            btn.addEventListener("dblclick", () => {
              const current = String(panel.attrs.label || `Tab ${i + 1}`);
              const next = window.prompt(labels.tabsRenamePrompt, current)?.trim();
              if (!next || next === current) return;
              const pos = getPos();
              if (typeof pos !== "number") return;
              const panelPos = pos + childOffset(i);
              view.dispatch(
                view.state.tr.setNodeMarkup(panelPos, undefined, {
                  ...panel.attrs,
                  label: next,
                }),
              );
            });
            list.append(btn);
          }
          applyActivePanel();
        };

        addBtn.addEventListener("click", () => {
          const pos = getPos();
          if (typeof pos !== "number") return;
          const nextIdx = currentNode.childCount;
          const panelType = view.state.schema.nodes.tabPanel;
          const paraType = view.state.schema.nodes.paragraph;
          if (!panelType || !paraType) return;
          const newPanel = panelType.create({ label: `Tab ${nextIdx + 1}` }, paraType.create());
          const insertPos = pos + currentNode.nodeSize - 1;
          activeIndex = nextIdx;
          view.dispatch(view.state.tr.insert(insertPos, newPanel));
        });

        const swapPanels = (fromIdx: number, toIdx: number) => {
          const pos = getPos();
          if (typeof pos !== "number") return;
          if (toIdx < 0 || toIdx >= currentNode.childCount) return;
          const nextPanels = Array.from({ length: currentNode.childCount }, (_, idx) =>
            currentNode.child(idx),
          );
          const [moved] = nextPanels.splice(fromIdx, 1);
          nextPanels.splice(toIdx, 0, moved!);
          activeIndex = toIdx;
          const replacement = currentNode.type.create(currentNode.attrs, nextPanels);
          view.dispatch(view.state.tr.replaceWith(pos, pos + currentNode.nodeSize, replacement));
        };

        leftBtn.addEventListener("click", () => swapPanels(activeIndex, activeIndex - 1));
        rightBtn.addEventListener("click", () => swapPanels(activeIndex, activeIndex + 1));

        delBtn.addEventListener("click", () => {
          if (currentNode.childCount <= 1) return;
          const pos = getPos();
          if (typeof pos !== "number") return;
          const from = pos + childOffset(activeIndex);
          const to = from + currentNode.child(activeIndex).nodeSize;
          activeIndex = Math.max(0, activeIndex - 1);
          view.dispatch(view.state.tr.delete(from, to));
        });

        const sync = (nextNode: typeof node) => {
          if (nextNode.type !== currentNode.type) return false;
          currentNode = nextNode;
          if (activeIndex >= currentNode.childCount) activeIndex = currentNode.childCount - 1;
          renderHeader();
          queueMicrotask(applyActivePanel);
          return true;
        };

        sync(node);
        return {
          dom,
          contentDOM,
          update: sync,
          stopEvent: (event) => bar.contains(event.target as globalThis.Node | null),
          ignoreMutation: (mutation) => bar.contains(mutation.target as globalThis.Node | null),
        };
      };
    },
  });
}

function createInteractiveColumns(labels: RichNodeLabels) {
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
      return ({ node, view, getPos }) => {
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
        btn2.textContent = labels.columnsTwo;

        const btn3 = document.createElement("button");
        btn3.type = "button";
        btn3.className = "editor-chip-btn";
        btn3.textContent = labels.columnsThree;

        const swapBtn = document.createElement("button");
        swapBtn.type = "button";
        swapBtn.className = "editor-chip-btn";
        swapBtn.textContent = labels.columnsSwap;

        group.append(btn2, btn3, swapBtn);
        bar.append(group);

        const contentDOM = document.createElement("div");
        contentDOM.className = "columns-grid";

        dom.append(bar, contentDOM);

        let currentNode = node;

        const setColumnCount = (target: 2 | 3) => {
          if (currentNode.attrs.cols === target) return;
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
          return true;
        };

        sync(node);
        return {
          dom,
          contentDOM,
          update: sync,
          stopEvent: (event) => bar.contains(event.target as globalThis.Node | null),
          ignoreMutation: (mutation) => bar.contains(mutation.target as globalThis.Node | null),
        };
      };
    },
  });
}

export function createRichNodeExtensions(options: RichNodeOptions = {}) {
  const labels = { ...DEFAULT_RICH_NODE_LABELS, ...options.labels };
  return [
    createInteractiveVideo(labels, options.onPickMediaAsset),
    createInteractiveAudio(labels, options.onPickMediaAsset),
    createInteractiveDetails(labels),
    InteractiveDetailsSummary,
    PenriaDetailsContent,
    createInteractiveTabs(labels),
    PenriaTabPanel,
    createInteractiveColumns(labels),
    PenriaColumn,
  ];
}
