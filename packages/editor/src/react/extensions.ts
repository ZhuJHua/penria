import { safeReference } from "@penria/schema";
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
  PenriaDiaryLink,
  PenriaDocument,
  PenriaHorizontalRule,
  PenriaImage,
} from "../schema";
import { CALLOUT_VARIANTS, type CalloutVariant, CODE_LANGUAGES } from "./languages";
import { createRichNodeExtensions, type RichMediaAsset, type RichNodeLabels } from "./rich-nodes";

export type { RichMediaAsset, RichNodeLabels } from "./rich-nodes";

export interface PenriaEditorExtensionOptions {
  placeholder?: string;
  codeBlockLabel?: string;
  codeLanguageLabel?: string;
  plainTextLabel?: string;
  richNodeLabels?: Partial<RichNodeLabels>;
  onPickMediaAsset?: (
    kind: "audio" | "video" | "image",
    onSelect: (asset: RichMediaAsset) => void,
  ) => void;
}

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

const VALID_CALLOUTS = new Set<string>(CALLOUT_VARIANTS);

function normalizeCalloutVariant(raw: string | null | undefined): CalloutVariant {
  const lower = (raw ?? "").trim().toLowerCase();
  if (lower === "note") return "info";
  return VALID_CALLOUTS.has(lower) ? (lower as CalloutVariant) : "info";
}

function createInteractiveCodeBlock(options: {
  codeBlockLabel: string;
  codeLanguageLabel: string;
  plainTextLabel: string;
}) {
  return PenriaCodeBlock.extend({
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
    addNodeView() {
      return ({ node, view, getPos }) => {
        const dom = document.createElement("div");
        dom.className = "editor-code";

        const header = document.createElement("div");
        header.className = "editor-code-bar mono";
        header.contentEditable = "false";

        const label = document.createElement("span");
        label.textContent = options.codeBlockLabel;

        const selectWrap = document.createElement("span");
        selectWrap.className = "select-wrap";

        const select = document.createElement("select");
        select.className = "code-language mono";
        select.setAttribute("aria-label", options.codeLanguageLabel);
        for (const lang of CODE_LANGUAGES) {
          select.add(
            new Option(lang.value === "" ? options.plainTextLabel : lang.label, lang.value),
          );
        }
        selectWrap.append(select);
        header.append(label, selectWrap);

        const pre = document.createElement("pre");
        const code = document.createElement("code");
        pre.append(code);
        dom.append(header, pre);

        let currentNode = node;
        const sync = (nextNode: typeof node) => {
          if (nextNode.type !== currentNode.type) return false;
          currentNode = nextNode;
          const language = String(nextNode.attrs.language ?? "");
          if (language && ![...select.options].some((opt) => opt.value === language)) {
            select.add(new Option(language, language));
          }
          select.value = language;
          code.className = language ? `language-${language}` : "";
          label.textContent = nextNode.attrs.filename
            ? String(nextNode.attrs.filename)
            : options.codeBlockLabel;
          return true;
        };

        select.addEventListener("change", () => {
          const pos = getPos();
          if (typeof pos !== "number") return;
          view.dispatch(
            view.state.tr.setNodeMarkup(pos, undefined, {
              ...currentNode.attrs,
              language: select.value || null,
            }),
          );
        });

        sync(node);
        return {
          dom,
          contentDOM: code,
          update: sync,
          stopEvent: (event) => header.contains(event.target as globalThis.Node | null),
          ignoreMutation: (mutation) => header.contains(mutation.target as globalThis.Node | null),
        };
      };
    },
  });
}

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
          return {
            src,
            alt: img.getAttribute("alt") || null,
            name: img.getAttribute("alt") || null,
            caption: figcaption?.textContent?.trim() || null,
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
        const { $from } = this.editor.state.selection;
        for (let d = $from.depth; d > 0; d--) {
          if ($from.node(d).type.name === this.name) {
            const after = $from.after(d);
            return this.editor
              .chain()
              .insertContentAt(after, { type: "paragraph" })
              .setTextSelection(after + 1)
              .run();
          }
        }
        return false;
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
});

function createPlaceholderExtension(placeholder: string) {
  return Extension.create({
    name: "penriaPlaceholder",
    addDecorations() {
      return {
        update: "document",
        shouldUpdate: ({ tr }) => tr.docChanged || tr.selectionSet,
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
              "data-placeholder": placeholder,
            }),
          ];
        },
      };
    },
  });
}

export function createPenriaEditorExtensions(options: PenriaEditorExtensionOptions = {}) {
  const placeholder = options.placeholder ?? "Type / to insert a block";
  const codeBlockLabel = options.codeBlockLabel ?? "Code";
  const codeLanguageLabel = options.codeLanguageLabel ?? "Code language";
  const plainTextLabel = options.plainTextLabel ?? "Plain text";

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
    Highlight.configure({ multicolor: true }),
    TableKit,
    TaskList,
    TaskItem.configure({ nested: true }),
    PenriaDocument,
    createInteractiveCodeBlock({ codeBlockLabel, codeLanguageLabel, plainTextLabel }),
    InteractiveHorizontalRule,
    InteractiveImage,
    ...createRichNodeExtensions({
      labels: options.richNodeLabels,
      onPickMediaAsset: options.onPickMediaAsset,
    }),
    PenriaAttachment,
    PenriaDiaryLink,
    InteractiveCallout,
    createPlaceholderExtension(placeholder),
  ];
}
