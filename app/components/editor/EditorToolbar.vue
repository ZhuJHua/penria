<script setup lang="ts">
import {
  Bold,
  CheckSquare,
  ChevronDown,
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
  Link2,
  List,
  ListOrdered,
  Minus,
  Music,
  PanelTop,
  Plus,
  Quote,
  Sigma,
  SquareSigma,
  Strikethrough,
  Table,
  Underline,
  Workflow,
} from "@lucide/vue";
import { ActionMenu, type ActionMenuItem, Button, IconButton, Input } from "@penria/ui";
import type { Editor } from "@tiptap/core";
import { computed } from "vue";
import { CALLOUT_VARIANTS } from "#shared/editor/tiptap";
import { type Locale, t } from "#shared/i18n/admin";
import { EDITOR_UI } from "./editor-helpers";

const props = withDefaults(
  defineProps<{
    editor: Editor | null;
    locale: Locale;
    disabled?: boolean;
    selectionTick?: number;
  }>(),
  {
    disabled: false,
    selectionTick: 0,
  },
);

const emit = defineEmits<{
  openLink: [];
  pickMedia: [kind: "image" | "audio" | "video", position?: number];
}>();

const isZh = computed(() => props.locale === "zh-CN");

function isActive(name: string, attrs?: Record<string, unknown>): boolean {
  // Access selectionTick so Vue re-evaluates active states on editor selection changes.
  void props.selectionTick;
  return Boolean(props.editor?.isActive(name, attrs));
}

const isCodeBlockActive = computed(() => isActive("codeBlock"));
const isTableActive = computed(() => isActive("table"));

const codeFilename = computed(() => {
  void props.selectionTick;
  if (!props.editor?.isActive("codeBlock")) return "";
  return String(props.editor.getAttributes("codeBlock").filename ?? "");
});

function updateCodeFilename(raw: string) {
  const value = raw.trim() ? raw : null;
  props.editor?.chain().updateAttributes("codeBlock", { filename: value }).run();
}

function insertInlineMath() {
  const ed = props.editor;
  if (!ed) return;
  const { from, to } = ed.state.selection;
  const selected = from !== to ? ed.state.doc.textBetween(from, to) : "E = mc^2";
  ed.chain().focus().insertContent(`$${selected}$`).run();
}

function insertBlockMath() {
  props.editor
    ?.chain()
    .focus()
    .insertContent({
      type: "codeBlock",
      attrs: { language: "math", filename: null, highlightLines: null },
      content: [{ type: "text", text: "\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}" }],
    })
    .run();
}

function insertMermaid() {
  props.editor
    ?.chain()
    .focus()
    .insertContent({
      type: "codeBlock",
      attrs: { language: "mermaid", filename: null, highlightLines: null },
      content: [{ type: "text", text: "graph TD\n  A[Start] --> B[End]" }],
    })
    .run();
}

function triggerMedia(kind: "image" | "audio" | "video") {
  if (!props.editor) return;
  emit("pickMedia", kind, props.editor.state.selection.from);
}

const calloutMenuItems: ActionMenuItem[] = CALLOUT_VARIANTS.map((variant) => ({
  id: variant,
  label: variant === "info" ? "NOTE · Info" : variant.toUpperCase(),
  onSelect: () => props.editor?.chain().focus().setCallout(variant).run(),
}));

const insertMenuItems = computed<ActionMenuItem[]>(() => [
  {
    id: "code",
    label: t(props.locale, "editorToolCodeBlock"),
    icon: Code2,
    onSelect: () => props.editor?.chain().focus().toggleCodeBlock().run(),
  },
  ...calloutMenuItems.map((item) => ({
    ...item,
    icon: Info,
    label: `${t(props.locale, "editorToolCallout")} · ${item.id === "info" ? "NOTE" : item.label}`,
  })),
  {
    id: "math-inline",
    label: isZh.value ? "行内公式 ($…$)" : "Inline math ($…$)",
    icon: Sigma,
    onSelect: insertInlineMath,
  },
  {
    id: "math-block",
    label: isZh.value ? "块级公式 (KaTeX)" : "Math block (KaTeX)",
    icon: SquareSigma,
    onSelect: insertBlockMath,
  },
  {
    id: "mermaid",
    label: isZh.value ? "Mermaid 图表" : "Mermaid diagram",
    icon: Workflow,
    onSelect: insertMermaid,
  },
  {
    id: "audio",
    label: t(props.locale, "editorToolAudio"),
    icon: Music,
    onSelect: () => triggerMedia("audio"),
  },
  {
    id: "video",
    label: t(props.locale, "editorToolVideo"),
    icon: Film,
    onSelect: () => triggerMedia("video"),
  },
  {
    id: "details",
    label: t(props.locale, "editorToolDetails"),
    icon: ChevronsUpDown,
    onSelect: () =>
      props.editor
        ?.chain()
        .focus()
        .setDetails({ summary: t(props.locale, "editorDetailsSummary") })
        .run(),
  },
  {
    id: "tabs",
    label: t(props.locale, "editorToolTabs"),
    icon: PanelTop,
    onSelect: () => props.editor?.chain().focus().setTabs(["Tab 1", "Tab 2"]).run(),
  },
  {
    id: "columns-2",
    label: `${t(props.locale, "editorToolColumns")} · ${t(props.locale, "editorColumnsTwo")}`,
    icon: Columns2,
    onSelect: () => props.editor?.chain().focus().setColumns(2).run(),
  },
  {
    id: "columns-3",
    label: `${t(props.locale, "editorToolColumns")} · ${t(props.locale, "editorColumnsThree")}`,
    icon: Columns3,
    onSelect: () => props.editor?.chain().focus().setColumns(3).run(),
  },
  {
    id: "table",
    label: t(props.locale, "editorToolTable"),
    icon: Table,
    onSelect: () =>
      props.editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    id: "divider",
    label: t(props.locale, "editorToolDivider"),
    icon: Minus,
    onSelect: () => props.editor?.chain().focus().setHorizontalRule().run(),
  },
]);
</script>

<template>
  <div
    class="bg-paper md:supports-[backdrop-filter]:bg-paper/96 md:supports-[backdrop-filter]:backdrop-blur-[8px] border-b border-hairline mb-6 md:mb-8 md:sticky md:top-(--header-height) md:z-(--z-sticky)"
  >
    <div :class="[EDITOR_UI.desk, 'pb-2 md:py-2']">
      <div
        class="flex flex-nowrap items-center gap-1 overflow-x-auto no-scrollbar scroll-px-2 py-0.5 pr-4 md:flex-wrap md:overflow-visible md:py-0 md:pr-0"
        role="toolbar"
        :aria-label="t(locale, 'editorPageTitle')"
      >
        <IconButton
          variant="toolbar"
          :label="t(locale, 'editorToolBold')"
          :pressed="isActive('bold')"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().toggleBold().run()"
        >
          <Bold :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="t(locale, 'editorToolItalic')"
          :pressed="isActive('italic')"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().toggleItalic().run()"
        >
          <Italic :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="isZh ? '下划线' : 'Underline'"
          :pressed="isActive('underline')"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().toggleUnderline().run()"
        >
          <Underline :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="t(locale, 'editorToolStrike')"
          :pressed="isActive('strike')"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().toggleStrike().run()"
        >
          <Strikethrough :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="isZh ? '高亮' : 'Highlight'"
          :pressed="isActive('highlight')"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().toggleHighlight().run()"
        >
          <Highlighter :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="t(locale, 'editorToolCode')"
          :pressed="isActive('code')"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().toggleCode().run()"
        >
          <Code :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="t(locale, 'editorToolLink')"
          :pressed="isActive('link')"
          :disabled="!editor || disabled"
          @click="emit('openLink')"
        >
          <Link2 :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="t(locale, 'editorToolH2')"
          :pressed="isActive('heading', { level: 2 })"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().toggleHeading({ level: 2 }).run()"
        >
          <Heading2 :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="t(locale, 'editorToolH3')"
          :pressed="isActive('heading', { level: 3 })"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().toggleHeading({ level: 3 }).run()"
        >
          <Heading3 :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="isZh ? '四级标题' : 'Heading 4'"
          :pressed="isActive('heading', { level: 4 })"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().toggleHeading({ level: 4 }).run()"
        >
          <Heading4 :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="t(locale, 'editorToolQuote')"
          :pressed="isActive('blockquote')"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().toggleBlockquote().run()"
        >
          <Quote :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="t(locale, 'editorToolBulletList')"
          :pressed="isActive('bulletList')"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().toggleBulletList().run()"
        >
          <List :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="t(locale, 'editorToolOrderedList')"
          :pressed="isActive('orderedList')"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().toggleOrderedList().run()"
        >
          <ListOrdered :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="t(locale, 'editorToolTaskList')"
          :pressed="isActive('taskList')"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().toggleTaskList().run()"
        >
          <CheckSquare :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="t(locale, 'editorToolImage')"
          :disabled="!editor || disabled"
          @click="triggerMedia('image')"
        >
          <ImagePlus :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <!-- Mobile consolidated block insert trigger -->
        <ActionMenu
          class="flex-none md:hidden"
          trigger-variant="toolbar"
          trigger-class="border-hairline px-2.5"
          :label="t(locale, 'editorInsertBlock')"
          :items="insertMenuItems"
          :disabled="!editor || disabled"
          :restore-focus-on-select="false"
          align="start"
          loop
          @mousedown.prevent
        >
          <template #trigger>
            <Plus :size="15" class="shrink-0" aria-hidden="true" />
            <span class="text-meta whitespace-nowrap">{{ t(locale, "editorInsertBlock") }}</span>
          </template>
        </ActionMenu>

        <!-- Desktop block insert buttons -->
        <IconButton
          variant="toolbar"
          class="hidden md:inline-flex"
          :label="t(locale, 'editorToolCodeBlock')"
          :pressed="isCodeBlockActive"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().toggleCodeBlock().run()"
        >
          <Code2 :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <ActionMenu
          class="hidden flex-none md:inline-flex"
          trigger-variant="toolbar"
          :trigger-pressed="isActive('callout')"
          :label="t(locale, 'editorToolCallout')"
          :items="calloutMenuItems"
          :disabled="!editor || disabled"
          :restore-focus-on-select="false"
          align="start"
          loop
          @mousedown.prevent
        >
          <template #trigger>
            <Info :size="15" class="shrink-0" aria-hidden="true" />
            <ChevronDown :size="12" class="shrink-0" aria-hidden="true" />
          </template>
        </ActionMenu>

        <IconButton
          variant="toolbar"
          class="hidden md:inline-flex"
          :label="isZh ? '行内公式' : 'Inline math'"
          :tooltip="isZh ? '行内公式 ($…$)' : 'Inline math ($…$)'"
          :disabled="!editor || disabled"
          @click="insertInlineMath"
        >
          <Sigma :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          class="hidden md:inline-flex"
          :label="isZh ? '块级公式' : 'Math block'"
          :tooltip="isZh ? '块级公式 (KaTeX)' : 'Math block (KaTeX)'"
          :disabled="!editor || disabled"
          @click="insertBlockMath"
        >
          <SquareSigma :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          class="hidden md:inline-flex"
          :label="isZh ? 'Mermaid 图表' : 'Mermaid diagram'"
          :disabled="!editor || disabled"
          @click="insertMermaid"
        >
          <Workflow :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          class="hidden md:inline-flex"
          :label="t(locale, 'editorToolAudio')"
          :disabled="!editor || disabled"
          @click="triggerMedia('audio')"
        >
          <Music :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          class="hidden md:inline-flex"
          :label="t(locale, 'editorToolVideo')"
          :disabled="!editor || disabled"
          @click="triggerMedia('video')"
        >
          <Film :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          class="hidden md:inline-flex"
          :label="t(locale, 'editorToolDetails')"
          :pressed="isActive('details')"
          :disabled="!editor || disabled"
          @click="
            editor
              ?.chain()
              .focus()
              .setDetails({ summary: t(locale, 'editorDetailsSummary') })
              .run()
          "
        >
          <ChevronsUpDown :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          class="hidden md:inline-flex"
          :label="t(locale, 'editorToolTabs')"
          :pressed="isActive('tabs')"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().setTabs(['Tab 1', 'Tab 2']).run()"
        >
          <PanelTop :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          class="hidden md:inline-flex"
          :label="t(locale, 'editorToolColumns')"
          :pressed="isActive('columns')"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().setColumns(2).run()"
        >
          <Columns2 :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          class="hidden md:inline-flex"
          :label="t(locale, 'editorToolTable')"
          :pressed="isTableActive"
          :disabled="!editor || disabled"
          @click="
            editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
          "
        >
          <Table :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>

        <IconButton
          variant="toolbar"
          class="hidden md:inline-flex"
          :label="t(locale, 'editorToolDivider')"
          :disabled="!editor || disabled"
          @click="editor?.chain().focus().setHorizontalRule().run()"
        >
          <Minus :size="15" class="shrink-0" aria-hidden="true" />
        </IconButton>
      </div>

      <fieldset
        v-if="isCodeBlockActive && editor"
        class="fixed inset-x-0 bottom-0 z-(--z-sticky) bg-paper supports-[backdrop-filter]:bg-paper/96 supports-[backdrop-filter]:backdrop-blur-[8px] border-0 border-t border-hairline m-0 px-3 py-2 pb-[calc(8px+env(safe-area-inset-bottom))] shadow-popover min-w-0 flex flex-wrap items-center gap-2 md:static md:inset-auto md:z-auto md:bg-transparent md:backdrop-blur-none md:px-0 md:py-0 md:pt-2 md:mt-2 md:shadow-none"
        :aria-label="t(locale, 'editorToolCodeBlock')"
      >
        <label class="type-meta" for="editor-code-filename">
          {{ isZh ? "文件名" : "Filename" }}
        </label>
        <Input
          id="editor-code-filename"
          type="text"
          size="compact"
          monospace
          class="w-[min(260px,100%)] text-meta"
          :placeholder="isZh ? '可选，如 index.ts' : 'Optional, e.g. index.ts'"
          :model-value="codeFilename"
          :disabled="disabled"
          @update:model-value="updateCodeFilename"
        />
      </fieldset>

      <fieldset
        v-if="isTableActive && editor"
        class="fixed inset-x-0 bottom-0 z-(--z-sticky) bg-paper supports-[backdrop-filter]:bg-paper/96 supports-[backdrop-filter]:backdrop-blur-[8px] border-0 border-t border-hairline m-0 px-3 py-2 pb-[calc(8px+env(safe-area-inset-bottom))] shadow-popover min-w-0 flex flex-wrap items-center gap-2 md:static md:inset-auto md:z-auto md:bg-transparent md:backdrop-blur-none md:px-0 md:py-0 md:pt-2 md:mt-2 md:shadow-none"
        :aria-label="t(locale, 'editorToolTable')"
      >
        <Button
          :disabled="disabled"
          @mousedown.prevent
          @click="editor.chain().focus().addRowAfter().run()"
        >
          {{ isZh ? "+ 行" : "+ Row" }}
        </Button>
        <Button
          :disabled="disabled"
          @mousedown.prevent
          @click="editor.chain().focus().deleteRow().run()"
        >
          {{ isZh ? "- 行" : "- Row" }}
        </Button>
        <Button
          :disabled="disabled"
          @mousedown.prevent
          @click="editor.chain().focus().addColumnAfter().run()"
        >
          {{ isZh ? "+ 列" : "+ Col" }}
        </Button>
        <Button
          :disabled="disabled"
          @mousedown.prevent
          @click="editor.chain().focus().deleteColumn().run()"
        >
          {{ isZh ? "- 列" : "- Col" }}
        </Button>
        <Button
          tone="error"
          :disabled="disabled"
          @mousedown.prevent
          @click="editor.chain().focus().deleteTable().run()"
        >
          {{ isZh ? "删除表格" : "Delete table" }}
        </Button>
      </fieldset>
    </div>
  </div>
</template>
