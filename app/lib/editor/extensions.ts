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
import { CALLOUT_VARIANTS, type CalloutVariant, CODE_LANGUAGES } from "#shared/editor/tiptap";
import {
  mountNodeViewSelect,
  type NodeViewSelectOption,
  type NodeViewUiComponents,
} from "./node-view-controls";
import {
  createRichNodeExtensions,
  DEFAULT_RICH_NODE_LABELS,
  type RichMediaAsset,
  type RichNodeLabels,
} from "./rich-nodes";

export type { NodeViewUiComponents } from "./node-view-controls";
export type { RichMediaAsset, RichNodeLabels } from "./rich-nodes";

export interface EditorUiStrings {
  placeholder: string;
  codeBlockLabel: string;
  codeLanguageLabel: string;
  plainTextLabel: string;
  richNodeLabels: RichNodeLabels;
}

export interface PenriaEditorExtensionOptions {
  placeholder?: string;
  codeBlockLabel?: string;
  codeLanguageLabel?: string;
  plainTextLabel?: string;
  richNodeLabels?: Partial<RichNodeLabels>;
  getUi?: () => EditorUiStrings;
  subscribeUi?: (fn: () => void) => () => void;
  uiComponents?: NodeViewUiComponents;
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

const CALLOUT_LABELS: Record<CalloutVariant, string> = {
  info: "NOTE",
  tip: "TIP",
  warning: "WARNING",
  danger: "DANGER",
};

const BASE_CODE_LANGUAGE_OPTIONS: readonly NodeViewSelectOption[] = CODE_LANGUAGES.filter(
  (lang) => lang.value !== "",
).map((lang) => ({ value: lang.value, label: lang.label }));

const KNOWN_CODE_LANGUAGES = new Set(BASE_CODE_LANGUAGE_OPTIONS.map((lang) => lang.value));

const CALLOUT_VARIANT_OPTIONS: readonly NodeViewSelectOption[] = CALLOUT_VARIANTS.map(
  (variant) => ({
    value: variant,
    label: CALLOUT_LABELS[variant],
  }),
);

function buildCodeLanguageOptions(language: string): readonly NodeViewSelectOption[] {
  if (!language || KNOWN_CODE_LANGUAGES.has(language)) {
    return BASE_CODE_LANGUAGE_OPTIONS;
  }
  return [...BASE_CODE_LANGUAGE_OPTIONS, { value: language, label: language }];
}

function normalizeCalloutVariant(raw: string | null | undefined): CalloutVariant {
  const lower = (raw ?? "").trim().toLowerCase();
  if (lower === "note") return "info";
  return VALID_CALLOUTS.has(lower) ? (lower as CalloutVariant) : "info";
}

function createInteractiveCodeBlock(
  getUi: () => EditorUiStrings,
  subscribeUi?: (fn: () => void) => () => void,
  uiComponents?: NodeViewUiComponents,
) {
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
      return ({ node, view, getPos, editor }) => {
        const dom = document.createElement("div");
        dom.className = "editor-code";

        const header = document.createElement("div");
        header.className = "editor-code-bar mono";
        header.contentEditable = "false";

        const label = document.createElement("span");

        const selectWrap = document.createElement("span");
        selectWrap.className = "select-wrap";
        header.append(label, selectWrap);

        const pre = document.createElement("pre");
        const code = document.createElement("code");
        pre.append(code);
        dom.append(header, pre);

        let currentNode = node;

        const selectControl = uiComponents
          ? mountNodeViewSelect(
              selectWrap,
              uiComponents,
              {
                modelValue: String(node.attrs.language ?? "") || null,
                options: buildCodeLanguageOptions(String(node.attrs.language ?? "")),
                emptyLabel: getUi().plainTextLabel,
                emptyValue: "",
                ariaLabel: getUi().codeLanguageLabel,
                disabled: !editor.isEditable,
                triggerClass:
                  "code-language mono w-auto min-w-[128px] min-h-[28px] py-0.5 text-caption",
              },
              (nextValue) => {
                if (!editor.isEditable) return;
                const pos = getPos();
                if (typeof pos !== "number") return;
                const language = nextValue || null;
                if (language === (currentNode.attrs.language ?? null)) return;
                view.dispatch(
                  view.state.tr.setNodeMarkup(pos, undefined, {
                    ...currentNode.attrs,
                    language,
                  }),
                );
              },
            )
          : null;

        const syncUi = () => {
          const ui = getUi();
          const language = String(currentNode.attrs.language ?? "");
          selectControl?.update({
            modelValue: language || null,
            options: buildCodeLanguageOptions(language),
            emptyLabel: ui.plainTextLabel,
            ariaLabel: ui.codeLanguageLabel,
            disabled: !editor.isEditable,
          });
          label.textContent = currentNode.attrs.filename
            ? String(currentNode.attrs.filename)
            : ui.codeBlockLabel;
        };

        const sync = (nextNode: typeof node) => {
          if (nextNode.type !== currentNode.type) return false;
          currentNode = nextNode;
          const language = String(nextNode.attrs.language ?? "");
          code.className = language ? `language-${language}` : "";
          syncUi();
          return true;
        };

        const unsubscribe = subscribeUi?.(syncUi);
        sync(node);
        return {
          dom,
          contentDOM: code,
          update: sync,
          destroy: () => {
            unsubscribe?.();
            selectControl?.destroy();
          },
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

function createInteractiveCallout(
  getUi: () => EditorUiStrings,
  subscribeUi?: (fn: () => void) => () => void,
  uiComponents?: NodeViewUiComponents,
) {
  return PenriaCallout.extend({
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
    addNodeView() {
      return ({ node, view, getPos, editor }) => {
        const dom = document.createElement("aside");
        dom.className = "editor-callout";

        const bar = document.createElement("div");
        bar.className = "editor-callout-bar";
        bar.contentEditable = "false";

        const selectWrap = document.createElement("span");
        selectWrap.className = "select-wrap";
        bar.append(selectWrap);

        const contentDOM = document.createElement("div");
        contentDOM.className = "editor-callout-body";

        dom.append(bar, contentDOM);

        let currentNode = node;

        const selectControl = uiComponents
          ? mountNodeViewSelect(
              selectWrap,
              uiComponents,
              {
                modelValue: normalizeCalloutVariant(node.attrs.variant),
                options: CALLOUT_VARIANT_OPTIONS,
                ariaLabel: getUi().richNodeLabels.calloutVariantLabel,
                disabled: !editor.isEditable,
                triggerClass: "editor-callout-select w-auto min-w-[104px] min-h-[28px] py-0.5",
              },
              (nextValue) => {
                if (!editor.isEditable || !nextValue) return;
                const pos = getPos();
                if (typeof pos !== "number") return;
                const variant = normalizeCalloutVariant(nextValue);
                if (variant === normalizeCalloutVariant(currentNode.attrs.variant)) return;
                view.dispatch(
                  view.state.tr.setNodeMarkup(pos, undefined, {
                    ...currentNode.attrs,
                    variant,
                  }),
                );
              },
            )
          : null;

        const syncUi = () => {
          selectControl?.update({
            modelValue: normalizeCalloutVariant(currentNode.attrs.variant),
            ariaLabel: getUi().richNodeLabels.calloutVariantLabel,
            disabled: !editor.isEditable,
          });
        };

        const sync = (nextNode: typeof node) => {
          if (nextNode.type !== currentNode.type) return false;
          currentNode = nextNode;
          const variant = normalizeCalloutVariant(nextNode.attrs.variant);
          dom.setAttribute("data-callout", variant);
          syncUi();
          return true;
        };

        const unsubscribe = subscribeUi?.(syncUi);
        sync(node);
        return {
          dom,
          contentDOM,
          update: sync,
          destroy: () => {
            unsubscribe?.();
            selectControl?.destroy();
          },
          stopEvent: (event) => bar.contains(event.target as globalThis.Node | null),
          ignoreMutation: (mutation) => bar.contains(mutation.target as globalThis.Node | null),
        };
      };
    },
  });
}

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

export function createPenriaEditorExtensions(options: PenriaEditorExtensionOptions = {}) {
  const staticUi: EditorUiStrings = {
    placeholder: options.placeholder ?? "Type / to insert a block",
    codeBlockLabel: options.codeBlockLabel ?? "Code",
    codeLanguageLabel: options.codeLanguageLabel ?? "Code language",
    plainTextLabel: options.plainTextLabel ?? "Plain text",
    richNodeLabels: { ...DEFAULT_RICH_NODE_LABELS, ...options.richNodeLabels },
  };
  const getUi = options.getUi ?? (() => staticUi);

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
    createInteractiveCodeBlock(getUi, options.subscribeUi, options.uiComponents),
    InteractiveHorizontalRule,
    ...createRichNodeExtensions({
      getLabels: () => getUi().richNodeLabels,
      subscribeUi: options.subscribeUi,
      uiComponents: options.uiComponents,
      onPickMediaAsset: options.onPickMediaAsset,
    }),
    PenriaAttachment,
    createInteractiveCallout(getUi, options.subscribeUi, options.uiComponents),
    createPlaceholderExtension(() => getUi().placeholder),
  ];
}
