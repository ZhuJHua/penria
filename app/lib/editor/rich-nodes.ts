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
import { createActiveTabPlugin } from "./active-tab";
import { vueNodeView } from "./node-view";
import AudioView from "./views/AudioView.vue";
import ColumnsView from "./views/ColumnsView.vue";
import DetailsView from "./views/DetailsView.vue";
import ImageView from "./views/ImageView.vue";
import TabsView from "./views/TabsView.vue";
import VideoView from "./views/VideoView.vue";

/** Leaves a container for a new paragraph after it. */
export function exitContainer(editor: Editor, containerName: string) {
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

const InteractiveImage = PenriaImage.extend({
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
  addNodeView: () => vueNodeView(ImageView),
});

const InteractiveAudio = PenriaAudio.extend({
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
  addNodeView: () => vueNodeView(AudioView),
});

const InteractiveVideo = PenriaVideo.extend({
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
  addNodeView: () => vueNodeView(VideoView),
});

const InteractiveDetails = PenriaDetails.extend({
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
                content: attrs?.summary ? [{ type: "text", text: attrs.summary }] : [],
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
        return exitContainer(this.editor, this.name);
      },
    };
  },
  addNodeView: () => vueNodeView(DetailsView),
});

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

const InteractiveTabs = PenriaTabs.extend({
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
        return exitContainer(this.editor, this.name);
      },
    };
  },
  addProseMirrorPlugins() {
    return [createActiveTabPlugin()];
  },
  addNodeView: () => vueNodeView(TabsView),
});

const InteractiveColumns = PenriaColumns.extend({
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
        return exitContainer(this.editor, this.name);
      },
    };
  },
  addNodeView: () => vueNodeView(ColumnsView),
});

export const richNodeExtensions = [
  InteractiveImage,
  InteractiveVideo,
  InteractiveAudio,
  InteractiveDetails,
  InteractiveDetailsSummary,
  PenriaDetailsContent,
  InteractiveTabs,
  PenriaTabPanel,
  InteractiveColumns,
  PenriaColumn,
];
