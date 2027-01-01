import { Decoration, Extension, InputRule, textblockTypeInputRule } from "@tiptap/core";
import Highlight from "@tiptap/extension-highlight";
import Link from "@tiptap/extension-link";
import { TableKit } from "@tiptap/extension-table";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import StarterKit from "@tiptap/starter-kit";
import {
  PenriaAttachment,
  PenriaCallout,
  PenriaCodeBlock,
  PenriaDocument,
  PenriaHorizontalRule,
} from "#shared/editor/schema";
import type { CalloutVariant } from "#shared/editor/tiptap";
import { normalizeCalloutVariant } from "./callout";
import { vueNodeView } from "./node-view";
import { exitContainer, richNodeExtensions } from "./rich-nodes";
import CalloutView from "./views/CalloutView.vue";
import CodeBlockView from "./views/CodeBlockView.vue";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    penriaCodeBlock: {
      setCodeBlock: (attrs?: { language?: string | null }) => ReturnType;
      toggleCodeBlock: (attrs?: { language?: string | null }) => ReturnType;
    };
    penriaHorizontalRule: {
      setHorizontalRule: () => ReturnType;
    };
    penriaImage: {
      setImage: (attrs: {
        src: string;
        alt?: string | null;
        name?: string | null;
        mediaId?: string | null;
        caption?: string | null;
        width?: number | null;
        height?: number | null;
      }) => ReturnType;
    };
    penriaCallout: {
      setCallout: (variant: CalloutVariant) => ReturnType;
    };
    penriaAudio: {
      setAudio: (attrs: {
        src: string;
        name?: string | null;
        mediaId?: string | null;
        title?: string | null;
        artist?: string | null;
        cover?: string | null;
      }) => ReturnType;
    };
    penriaVideo: {
      setVideo: (attrs: {
        src: string;
        name?: string | null;
        mediaId?: string | null;
        widthPercent?: number | null;
        poster?: string | null;
        caption?: string | null;
      }) => ReturnType;
    };
    penriaDetails: {
      setDetails: (attrs?: { open?: boolean; summary?: string }) => ReturnType;
    };
    penriaTabs: {
      setTabs: (labels?: string[]) => ReturnType;
    };
    penriaColumns: {
      setColumns: (cols?: 2 | 3) => ReturnType;
    };
  }
}

const InteractiveCodeBlock = PenriaCodeBlock.extend({
  addCommands() {
    return {
      setCodeBlock:
        (attrs) =>
        ({ commands }) =>
          commands.setNode(this.name, {
            language: attrs?.language ?? null,
            filename: null,
            highlightLines: null,
          }),
      toggleCodeBlock:
        (attrs) =>
        ({ commands }) =>
          commands.toggleNode(this.name, "paragraph", {
            language: attrs?.language ?? null,
            filename: null,
            highlightLines: null,
          }),
    };
  },
  addInputRules() {
    return [
      textblockTypeInputRule({
        find: /^```([a-z0-9+-]*)\s$/i,
        type: this.type,
        getAttributes: (match) => ({
          language: match[1]?.toLowerCase() || null,
          filename: null,
          highlightLines: null,
        }),
      }),
    ];
  },
  addKeyboardShortcuts() {
    return {
      "Mod-Alt-c": () => this.editor.commands.toggleCodeBlock(),
      Tab: () => {
        if (!this.editor.isActive(this.name)) return false;
        return this.editor.commands.insertContent("  ");
      },
      "Mod-Enter": () => {
        if (!this.editor.isActive(this.name)) return false;
        return this.editor.commands.exitCode();
      },
      Backspace: () => {
        const { selection } = this.editor.state;
        if (!selection.empty) return false;
        const { $from } = selection;
        if ($from.parent.type.name !== this.name) return false;
        if ($from.parentOffset === 0 && $from.parent.textContent.length === 0) {
          return this.editor.commands.setNode("paragraph");
        }
        return false;
      },
    };
  },
  addNodeView: () => vueNodeView(CodeBlockView),
});

const InteractiveHorizontalRule = PenriaHorizontalRule.extend({
  selectable: true,
  addCommands() {
    return {
      setHorizontalRule:
        () =>
        ({ chain }) =>
          chain()
            .insertContent([
              { type: this.name, attrs: { variant: "solid", label: null } },
              { type: "paragraph" },
            ])
            .run(),
    };
  },
  addInputRules() {
    return [
      new InputRule({
        find: /^(?:---|___|\*\*\*)$/,
        handler: ({ state, range }) => {
          state.tr.replaceRangeWith(
            Math.max(0, range.from - 1),
            range.to,
            this.type.create({ variant: "solid", label: null }),
          );
        },
      }),
    ];
  },
});

const InteractiveCallout = PenriaCallout.extend({
  parseHTML() {
    return [
      {
        tag: "aside[data-callout]",
        getAttrs: (element) => {
          if (!(element instanceof HTMLElement)) return false;
          return {
            variant: normalizeCalloutVariant(element.getAttribute("data-callout")),
            title: null,
          };
        },
      },
    ];
  },
  addCommands() {
    return {
      setCallout:
        (variant) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: { variant, title: null },
            content: [{ type: "paragraph" }],
          }),
    };
  },
  addKeyboardShortcuts() {
    return {
      "Mod-Enter": () => {
        if (!this.editor.isActive(this.name)) return false;
        return exitContainer(this.editor, this.name);
      },
      Backspace: () => {
        const { selection } = this.editor.state;
        if (!selection.empty) return false;
        const { $from } = selection;
        if (
          $from.parent.type.name === "paragraph" &&
          $from.parentOffset === 0 &&
          $from.parent.content.size === 0 &&
          $from.depth >= 2 &&
          $from.node($from.depth - 1).type.name === this.name &&
          $from.node($from.depth - 1).childCount === 1
        ) {
          return this.editor.commands.lift(this.name);
        }
        return false;
      },
    };
  },
  addNodeView: () => vueNodeView(CalloutView),
});

function createPlaceholderExtension(getPlaceholder: () => string) {
  return Extension.create({
    name: "penriaPlaceholder",
    addDecorations() {
      return {
        update: "document",
        shouldUpdate: ({ tr }) =>
          tr.docChanged || tr.selectionSet || Boolean(tr.getMeta("penriaUiSync")),
        create: ({ state }) => {
          const { selection } = state;
          if (!selection.empty) return [];
          const { $from } = selection;
          const parent = $from.parent;
          if (parent.type.name !== "paragraph" || parent.content.size > 0) return [];
          const pos = $from.before($from.depth);
          return [
            Decoration.Node(pos, pos + parent.nodeSize, {
              class: "is-empty",
              "data-placeholder": getPlaceholder(),
            }),
          ];
        },
      };
    },
  });
}

export function createPenriaEditorExtensions(getPlaceholder: () => string = () => "") {
  return [
    StarterKit.configure({
      document: false,
      codeBlock: false,
      horizontalRule: false,
      link: false,
      heading: { levels: [2, 3, 4] },
    }),
    Link.extend({
      addAttributes: () => ({ href: { default: null } }),
    }).configure({
      openOnClick: false,
      autolink: true,
    }),
    Highlight.configure({ multicolor: false }),
    TableKit,
    TaskList,
    TaskItem.configure({ nested: true }),
    PenriaDocument,
    InteractiveCodeBlock,
    InteractiveHorizontalRule,
    ...richNodeExtensions,
    PenriaAttachment,
    InteractiveCallout,
    createPlaceholderExtension(getPlaceholder),
  ];
}
