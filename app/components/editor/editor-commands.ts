import {
  Bold,
  CheckSquare,
  ChevronsUpDown,
  Code,
  Code2,
  Columns2,
  Columns3,
  Film,
  Heading2,
  Heading3,
  Heading4,
  Highlighter,
  ImagePlus,
  Info,
  Italic,
  List,
  ListOrdered,
  Minus,
  Music,
  PanelTop,
  Quote,
  Sigma,
  SquareSigma,
  Strikethrough,
  Table,
  Underline,
  Workflow,
} from "@lucide/vue";
import type { Editor } from "@tiptap/core";
import type { Component } from "vue";
import { CALLOUT_VARIANTS } from "#shared/editor/tiptap";
import { type Locale, t } from "#shared/i18n/admin";
import { CALLOUT_LABELS } from "~/lib/editor/callout";
import type { EditorMediaKind } from "~/lib/editor/context";

export interface EditorCommand {
  id: string;
  label: string;
  icon: Component;
  /** Extra words the slash menu matches, in both languages. */
  keywords?: string;
  /** Node or mark that shows the command as pressed. */
  active?: readonly [name: string, attrs?: Record<string, unknown>];
  run: (editor: Editor) => void;
}

/** One toolbar menu that the slash menu lists as separate commands. */
export interface EditorCommandGroup extends Omit<EditorCommand, "keywords" | "run"> {
  items: EditorCommand[];
}

export type EditorPickMedia = (kind: EditorMediaKind, position: number) => void;

export function createMarkCommands(locale: Locale): EditorCommand[] {
  return [
    {
      id: "bold",
      label: t(locale, "editorToolBold"),
      icon: Bold,
      active: ["bold"],
      run: (editor) => editor.chain().focus().toggleBold().run(),
    },
    {
      id: "italic",
      label: t(locale, "editorToolItalic"),
      icon: Italic,
      active: ["italic"],
      run: (editor) => editor.chain().focus().toggleItalic().run(),
    },
    {
      id: "underline",
      label: t(locale, "editorToolUnderline"),
      icon: Underline,
      active: ["underline"],
      run: (editor) => editor.chain().focus().toggleUnderline().run(),
    },
    {
      id: "strike",
      label: t(locale, "editorToolStrike"),
      icon: Strikethrough,
      active: ["strike"],
      run: (editor) => editor.chain().focus().toggleStrike().run(),
    },
    {
      id: "highlight",
      label: t(locale, "editorToolHighlight"),
      icon: Highlighter,
      active: ["highlight"],
      run: (editor) => editor.chain().focus().toggleHighlight().run(),
    },
    {
      id: "code-inline",
      label: t(locale, "editorToolCode"),
      icon: Code,
      active: ["code"],
      run: (editor) => editor.chain().focus().toggleCode().run(),
    },
  ];
}

export function createTextBlockCommands(
  locale: Locale,
  pickMedia: EditorPickMedia,
): EditorCommand[] {
  return [
    {
      id: "h2",
      label: t(locale, "editorToolH2"),
      icon: Heading2,
      keywords: "h2 heading2 标题 二级",
      active: ["heading", { level: 2 }],
      run: (editor) => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      id: "h3",
      label: t(locale, "editorToolH3"),
      icon: Heading3,
      keywords: "h3 heading3 标题 三级",
      active: ["heading", { level: 3 }],
      run: (editor) => editor.chain().focus().toggleHeading({ level: 3 }).run(),
    },
    {
      id: "h4",
      label: t(locale, "editorToolH4"),
      icon: Heading4,
      keywords: "h4 heading4 标题 四级",
      active: ["heading", { level: 4 }],
      run: (editor) => editor.chain().focus().toggleHeading({ level: 4 }).run(),
    },
    {
      id: "quote",
      label: t(locale, "editorToolQuote"),
      icon: Quote,
      keywords: "quote blockquote 引用",
      active: ["blockquote"],
      run: (editor) => editor.chain().focus().toggleBlockquote().run(),
    },
    {
      id: "bullet",
      label: t(locale, "editorToolBulletList"),
      icon: List,
      keywords: "ul bullet list 列表 无序",
      active: ["bulletList"],
      run: (editor) => editor.chain().focus().toggleBulletList().run(),
    },
    {
      id: "ordered",
      label: t(locale, "editorToolOrderedList"),
      icon: ListOrdered,
      keywords: "ol ordered number list 有序 列表",
      active: ["orderedList"],
      run: (editor) => editor.chain().focus().toggleOrderedList().run(),
    },
    {
      id: "task",
      label: t(locale, "editorToolTaskList"),
      icon: CheckSquare,
      keywords: "todo task checklist 任务 待办",
      active: ["taskList"],
      run: (editor) => editor.chain().focus().toggleTaskList().run(),
    },
    {
      id: "image",
      label: t(locale, "editorToolImage"),
      icon: ImagePlus,
      keywords: "image img photo 图片",
      run: (editor) => pickMedia("image", editor.state.selection.from),
    },
  ];
}

function insertCodeBlock(editor: Editor, language: string, text: string) {
  editor
    .chain()
    .focus()
    .insertContent({
      type: "codeBlock",
      attrs: { language, filename: null, highlightLines: null },
      content: [{ type: "text", text }],
    })
    .run();
}

export function createInsertCommands(
  locale: Locale,
  pickMedia: EditorPickMedia,
): Array<EditorCommand | EditorCommandGroup> {
  const callout = t(locale, "editorToolCallout");
  const columns = t(locale, "editorToolColumns");
  return [
    {
      id: "code",
      label: t(locale, "editorToolCodeBlock"),
      icon: Code2,
      keywords: "code pre 代码",
      active: ["codeBlock"],
      run: (editor) => editor.chain().focus().toggleCodeBlock().run(),
    },
    {
      id: "callout",
      label: callout,
      icon: Info,
      active: ["callout"],
      items: CALLOUT_VARIANTS.map((variant) => ({
        id: `callout-${variant}`,
        label: `${callout} · ${CALLOUT_LABELS[variant]}`,
        icon: Info,
        keywords: `callout ${variant} 提示`,
        run: (editor) => editor.chain().focus().setCallout(variant).run(),
      })),
    },
    {
      id: "math-inline",
      label: t(locale, "editorToolMathInline"),
      icon: Sigma,
      keywords: "math inline katex latex tex 公式 行内",
      run: (editor) => {
        const { from, to, empty } = editor.state.selection;
        const formula = empty ? "E = mc^2" : editor.state.doc.textBetween(from, to);
        editor.chain().focus().insertContent(`$${formula}$`).run();
      },
    },
    {
      id: "math-block",
      label: t(locale, "editorToolMathBlock"),
      icon: SquareSigma,
      keywords: "math block equation katex latex tex 公式 块级",
      run: (editor) => insertCodeBlock(editor, "math", "E = mc^2"),
    },
    {
      id: "mermaid",
      label: t(locale, "editorToolMermaid"),
      icon: Workflow,
      keywords: "mermaid diagram flowchart graph chart 图表 流程图",
      run: (editor) => insertCodeBlock(editor, "mermaid", "graph TD\n  A[Start] --> B[End]"),
    },
    {
      id: "audio",
      label: t(locale, "editorToolAudio"),
      icon: Music,
      keywords: "audio music sound mp3 音频 音乐 播放",
      run: (editor) => pickMedia("audio", editor.state.selection.from),
    },
    {
      id: "video",
      label: t(locale, "editorToolVideo"),
      icon: Film,
      keywords: "video mp4 movie clip 视频 播放",
      run: (editor) => pickMedia("video", editor.state.selection.from),
    },
    {
      id: "details",
      label: t(locale, "editorToolDetails"),
      icon: ChevronsUpDown,
      keywords: "details collapse fold accordion 折叠 展开",
      active: ["details"],
      run: (editor) =>
        editor
          .chain()
          .focus()
          .setDetails({ summary: t(locale, "editorDetailsSummary") })
          .run(),
    },
    {
      id: "tabs",
      label: t(locale, "editorToolTabs"),
      icon: PanelTop,
      keywords: "tabs tab switch 标签 页签 切换",
      active: ["tabs"],
      run: (editor) => editor.chain().focus().setTabs(["Tab 1", "Tab 2"]).run(),
    },
    {
      id: "columns",
      label: columns,
      icon: Columns2,
      active: ["columns"],
      items: [
        {
          id: "columns-2",
          label: `${columns} · ${t(locale, "editorColumnsTwo")}`,
          icon: Columns2,
          keywords: "columns column grid layout 2cols 分栏 多栏 双栏",
          run: (editor) => editor.chain().focus().setColumns(2).run(),
        },
        {
          id: "columns-3",
          label: `${columns} · ${t(locale, "editorColumnsThree")}`,
          icon: Columns3,
          keywords: "columns column grid layout 3cols 分栏 多栏 三栏",
          run: (editor) => editor.chain().focus().setColumns(3).run(),
        },
      ],
    },
    {
      id: "table",
      label: t(locale, "editorToolTable"),
      icon: Table,
      keywords: "table grid 表格",
      active: ["table"],
      run: (editor) =>
        editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    {
      id: "divider",
      label: t(locale, "editorToolDivider"),
      icon: Minus,
      keywords: "hr rule divider 分隔线",
      run: (editor) => editor.chain().focus().setHorizontalRule().run(),
    },
  ];
}

export function flattenCommands(
  commands: ReadonlyArray<EditorCommand | EditorCommandGroup>,
): EditorCommand[] {
  return commands.flatMap((command) => ("items" in command ? command.items : command));
}
