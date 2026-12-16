<script setup lang="ts">
import type { Editor } from "@tiptap/core";
import {
  Bold,
  CheckSquare,
  ChevronDown,
  ChevronsUpDown,
  Code,
  Code2,
  Columns2,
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
  Quote,
  Sigma,
  SquareSigma,
  Strikethrough,
  Table,
  Underline,
  Workflow,
} from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { CalloutVariant } from "#shared/editor/tiptap";
import { type Locale, t } from "#shared/i18n";
import { Button } from "~/components/ui";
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

const calloutMenuOpen = ref(false);
const calloutWrapRef = ref<HTMLElement | null>(null);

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

function updateCodeFilename(event: Event) {
  const value = (event.target as HTMLInputElement).value.trim() || null;
  props.editor?.chain().updateAttributes("codeBlock", { filename: value }).run();
}

function insertCallout(variant: CalloutVariant) {
  calloutMenuOpen.value = false;
  props.editor?.chain().focus().setCallout(variant).run();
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

function onDocumentClick(event: MouseEvent) {
  if (!calloutMenuOpen.value) return;
  if (calloutWrapRef.value && !calloutWrapRef.value.contains(event.target as Node | null)) {
    calloutMenuOpen.value = false;
  }
}

onMounted(() => document.addEventListener("click", onDocumentClick));
onBeforeUnmount(() => document.removeEventListener("click", onDocumentClick));

const calloutOptions: { variant: CalloutVariant; label: string }[] = [
  { variant: "info", label: "NOTE · Info" },
  { variant: "tip", label: "TIP" },
  { variant: "warning", label: "WARNING" },
  { variant: "danger", label: "DANGER" },
];
</script>

<template>
  <div>
    <div
      class="flex flex-nowrap items-center gap-1 overflow-x-auto no-scrollbar scroll-px-2 py-0.5 pr-4 md:flex-wrap md:overflow-visible md:py-0 md:pr-0"
      role="toolbar"
      :aria-label="t(locale, 'editorPageTitle')"
    >
      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolBold')"
        :title="t(locale, 'editorToolBold')"
        :aria-pressed="isActive('bold')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleBold().run()"
      >
        <Bold :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolItalic')"
        :title="t(locale, 'editorToolItalic')"
        :aria-pressed="isActive('italic')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleItalic().run()"
      >
        <Italic :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="isZh ? '下划线' : 'Underline'"
        :title="isZh ? '下划线' : 'Underline'"
        :aria-pressed="isActive('underline')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleUnderline().run()"
      >
        <Underline :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolStrike')"
        :title="t(locale, 'editorToolStrike')"
        :aria-pressed="isActive('strike')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleStrike().run()"
      >
        <Strikethrough :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="isZh ? '高亮' : 'Highlight'"
        :title="isZh ? '高亮' : 'Highlight'"
        :aria-pressed="isActive('highlight')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleHighlight().run()"
      >
        <Highlighter :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolCode')"
        :title="t(locale, 'editorToolCode')"
        :aria-pressed="isActive('code')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleCode().run()"
      >
        <Code :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolLink')"
        :title="t(locale, 'editorToolLink')"
        :aria-pressed="isActive('link')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="emit('openLink')"
      >
        <Link2 :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolH2')"
        :title="t(locale, 'editorToolH2')"
        :aria-pressed="isActive('heading', { level: 2 })"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleHeading({ level: 2 }).run()"
      >
        <Heading2 :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolH3')"
        :title="t(locale, 'editorToolH3')"
        :aria-pressed="isActive('heading', { level: 3 })"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleHeading({ level: 3 }).run()"
      >
        <Heading3 :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="isZh ? '四级标题' : 'Heading 4'"
        :title="isZh ? '四级标题' : 'Heading 4'"
        :aria-pressed="isActive('heading', { level: 4 })"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleHeading({ level: 4 }).run()"
      >
        <Heading4 :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolQuote')"
        :title="t(locale, 'editorToolQuote')"
        :aria-pressed="isActive('blockquote')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleBlockquote().run()"
      >
        <Quote :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolBulletList')"
        :title="t(locale, 'editorToolBulletList')"
        :aria-pressed="isActive('bulletList')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleBulletList().run()"
      >
        <List :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolOrderedList')"
        :title="t(locale, 'editorToolOrderedList')"
        :aria-pressed="isActive('orderedList')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleOrderedList().run()"
      >
        <ListOrdered :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolTaskList')"
        :title="t(locale, 'editorToolTaskList')"
        :aria-pressed="isActive('taskList')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleTaskList().run()"
      >
        <CheckSquare :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolCodeBlock')"
        :title="t(locale, 'editorToolCodeBlock')"
        :aria-pressed="isCodeBlockActive"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleCodeBlock().run()"
      >
        <Code2 :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <div ref="calloutWrapRef" class="relative inline-flex flex-none">
        <button
          type="button"
          :class="EDITOR_UI.toolButton"
          :aria-label="t(locale, 'editorToolCallout')"
          :title="t(locale, 'editorToolCallout')"
          :aria-pressed="isActive('callout')"
          :aria-expanded="calloutMenuOpen"
          aria-haspopup="menu"
          :disabled="!editor || disabled"
          @mousedown.prevent
          @click="calloutMenuOpen = !calloutMenuOpen"
        >
          <Info :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
          <ChevronDown :size="12" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        </button>
        <div
          v-if="calloutMenuOpen"
          class="absolute top-[calc(100%+4px)] start-0 z-[18] min-w-[180px] max-w-[min(260px,calc(100vw-24px))] p-1 bg-paper border border-hairline rounded-[3px] shadow-[0_8px_24px_rgb(25_25_23/12%)] grid gap-0.5"
          role="menu"
        >
          <button
            v-for="opt in calloutOptions"
            :key="opt.variant"
            type="button"
            role="menuitem"
            class="flex items-center gap-2 w-full min-h-[42px] md:min-h-[36px] px-2.5 py-1.5 border-0 rounded-[2px] bg-transparent text-ink font-sans font-ui-medium text-[14px] leading-[1.45] text-start no-underline transition-colors duration-(--ink-fast) ease-ink hover:not-disabled:bg-inset disabled:text-metadata disabled:opacity-65"
            @mousedown.prevent
            @click="insertCallout(opt.variant)"
          >
            <span class="flex-1 min-w-0 [overflow-wrap:anywhere]">{{ opt.label }}</span>
          </button>
        </div>
      </div>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="isZh ? '行内公式' : 'Inline math'"
        :title="isZh ? '行内公式 ($…$)' : 'Inline math ($…$)'"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="insertInlineMath"
      >
        <Sigma :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="isZh ? '块级公式' : 'Math block'"
        :title="isZh ? '块级公式 (KaTeX)' : 'Math block (KaTeX)'"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="insertBlockMath"
      >
        <SquareSigma :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="isZh ? 'Mermaid 图表' : 'Mermaid diagram'"
        :title="isZh ? 'Mermaid 图表' : 'Mermaid diagram'"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="insertMermaid"
      >
        <Workflow :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolImage')"
        :title="t(locale, 'editorToolImage')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="triggerMedia('image')"
      >
        <ImagePlus :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolAudio')"
        :title="t(locale, 'editorToolAudio')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="triggerMedia('audio')"
      >
        <Music :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolVideo')"
        :title="t(locale, 'editorToolVideo')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="triggerMedia('video')"
      >
        <Film :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolDetails')"
        :title="t(locale, 'editorToolDetails')"
        :aria-pressed="isActive('details')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="
          editor
            ?.chain()
            .focus()
            .setDetails({ summary: t(locale, 'editorDetailsSummary') })
            .run()
        "
      >
        <ChevronsUpDown :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolTabs')"
        :title="t(locale, 'editorToolTabs')"
        :aria-pressed="isActive('tabs')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().setTabs(['Tab 1', 'Tab 2']).run()"
      >
        <PanelTop :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolColumns')"
        :title="t(locale, 'editorToolColumns')"
        :aria-pressed="isActive('columns')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().setColumns(2).run()"
      >
        <Columns2 :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolTable')"
        :title="t(locale, 'editorToolTable')"
        :aria-pressed="isTableActive"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="
          editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
        "
      >
        <Table :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>

      <button
        type="button"
        :class="EDITOR_UI.toolButton"
        :aria-label="t(locale, 'editorToolDivider')"
        :title="t(locale, 'editorToolDivider')"
        :disabled="!editor || disabled"
        @mousedown.prevent
        @click="editor?.chain().focus().setHorizontalRule().run()"
      >
        <Minus :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
      </button>
    </div>

    <fieldset
      v-if="isCodeBlockActive && editor"
      class="border-0 m-0 p-0 min-w-0 flex flex-wrap items-center gap-2 mt-2 pt-2 border-t border-hairline"
      :aria-label="t(locale, 'editorToolCodeBlock')"
    >
      <label :class="EDITOR_UI.meta" for="editor-code-filename">
        {{ isZh ? "文件名" : "Filename" }}
      </label>
      <input
        id="editor-code-filename"
        type="text"
        class="w-[min(260px,100%)] min-w-0 max-w-full min-h-[32px] px-2 py-1 border border-hairline rounded-[2px] bg-paper text-ink font-mono text-[13px] transition-colors duration-(--ink-theme) ease-out focus:border-secondary"
        :placeholder="isZh ? '可选，如 index.ts' : 'Optional, e.g. index.ts'"
        :value="codeFilename"
        :disabled="disabled"
        @change="updateCodeFilename"
      >
    </fieldset>

    <fieldset
      v-if="isTableActive && editor"
      class="border-0 m-0 p-0 min-w-0 flex flex-wrap items-center gap-2 mt-2 pt-2 border-t border-hairline"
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
</template>
