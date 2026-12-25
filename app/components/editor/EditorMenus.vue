<script setup lang="ts">
import type { Editor } from "@tiptap/core";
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
import { type Component, computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import type { CalloutVariant } from "#shared/editor/tiptap";
import { type Locale, t } from "#shared/i18n";
import { Button, Dialog, Field } from "~/components/ui";
import { computeFloatingPosition } from "~/utils/floating";
import { isSafeLinkUrl } from "~/utils/format";
import { EDITOR_UI } from "./editor-helpers";

export interface EditorMenusHandle {
  scheduleUpdate: () => void;
  handleEditorKeyDown: (event: KeyboardEvent) => boolean;
  openLinkDialog: () => void;
}

interface SlashItem {
  id: string;
  label: string;
  keywords: string;
  icon: Component;
  run: (editor: Editor, pos: number) => void;
}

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
  pickInlineImage: [position: number];
  pickInlineAudio: [position: number];
  pickInlineVideo: [position: number];
}>();

const bubble = ref<{ left: number; top: number } | null>(null);
const slash = ref<{
  left: number;
  top: number;
  from: number;
  to: number;
  query: string;
} | null>(null);
const slashIndex = ref(0);
const bubbleRef = ref<HTMLDivElement | null>(null);
const slashRef = ref<HTMLDivElement | null>(null);
const linkOpen = ref(false);
const linkUrl = ref("");
const linkError = ref<string | null>(null);

let rafId: number | null = null;

function insertCallout(instance: Editor, variant: CalloutVariant) {
  instance.chain().focus().setCallout(variant).run();
}

const isZh = computed(() => props.locale === "zh-CN");

const slashItems = computed<SlashItem[]>(() => [
  {
    id: "h2",
    label: t(props.locale, "editorToolH2"),
    keywords: "h2 heading2 标题 二级",
    icon: Heading2,
    run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    id: "h3",
    label: t(props.locale, "editorToolH3"),
    keywords: "h3 heading3 标题 三级",
    icon: Heading3,
    run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run(),
  },
  {
    id: "h4",
    label: isZh.value ? "四级标题" : "Heading 4",
    keywords: "h4 heading4 标题 四级",
    icon: Heading4,
    run: (ed) => ed.chain().focus().toggleHeading({ level: 4 }).run(),
  },
  {
    id: "bullet",
    label: t(props.locale, "editorToolBulletList"),
    keywords: "ul bullet list 列表 无序",
    icon: List,
    run: (ed) => ed.chain().focus().toggleBulletList().run(),
  },
  {
    id: "ordered",
    label: t(props.locale, "editorToolOrderedList"),
    keywords: "ol ordered number list 有序 列表",
    icon: ListOrdered,
    run: (ed) => ed.chain().focus().toggleOrderedList().run(),
  },
  {
    id: "task",
    label: t(props.locale, "editorToolTaskList"),
    keywords: "todo task checklist 任务 待办",
    icon: CheckSquare,
    run: (ed) => ed.chain().focus().toggleTaskList().run(),
  },
  {
    id: "quote",
    label: t(props.locale, "editorToolQuote"),
    keywords: "quote blockquote 引用",
    icon: Quote,
    run: (ed) => ed.chain().focus().toggleBlockquote().run(),
  },
  {
    id: "code",
    label: t(props.locale, "editorToolCodeBlock"),
    keywords: "code pre 代码",
    icon: Code2,
    run: (ed) => ed.chain().focus().setCodeBlock().run(),
  },
  {
    id: "math-inline",
    label: isZh.value ? "行内公式 ($…$)" : "Inline math ($…$)",
    keywords: "math inline katex latex tex 公式 行内",
    icon: Sigma,
    run: (ed) => ed.chain().focus().insertContent("$E = mc^2$").run(),
  },
  {
    id: "math-block",
    label: isZh.value ? "块级公式 (KaTeX)" : "Math block (KaTeX)",
    keywords: "math block equation katex latex tex 公式 块级",
    icon: SquareSigma,
    run: (ed) =>
      ed
        .chain()
        .focus()
        .insertContent({
          type: "codeBlock",
          attrs: { language: "math", filename: null, highlightLines: null },
          content: [{ type: "text", text: "E = mc^2" }],
        })
        .run(),
  },
  {
    id: "mermaid",
    label: isZh.value ? "Mermaid 图表" : "Mermaid diagram",
    keywords: "mermaid diagram flowchart graph chart 图表 流程图",
    icon: Workflow,
    run: (ed) =>
      ed
        .chain()
        .focus()
        .insertContent({
          type: "codeBlock",
          attrs: { language: "mermaid", filename: null, highlightLines: null },
          content: [{ type: "text", text: "graph TD\n  A[Start] --> B[End]" }],
        })
        .run(),
  },
  {
    id: "callout-info",
    label: `${t(props.locale, "editorToolCallout")} · NOTE`,
    keywords: "callout note info 提示",
    icon: Info,
    run: (ed) => insertCallout(ed, "info"),
  },
  {
    id: "callout-tip",
    label: `${t(props.locale, "editorToolCallout")} · TIP`,
    keywords: "callout tip 技巧 建议",
    icon: Info,
    run: (ed) => insertCallout(ed, "tip"),
  },
  {
    id: "callout-warning",
    label: `${t(props.locale, "editorToolCallout")} · WARNING`,
    keywords: "callout warning 注意 警告",
    icon: Info,
    run: (ed) => insertCallout(ed, "warning"),
  },
  {
    id: "callout-danger",
    label: `${t(props.locale, "editorToolCallout")} · DANGER`,
    keywords: "callout danger 危险",
    icon: Info,
    run: (ed) => insertCallout(ed, "danger"),
  },
  {
    id: "image",
    label: t(props.locale, "editorToolImage"),
    keywords: "image img photo 图片",
    icon: ImagePlus,
    run: (_ed, pos) => emit("pickInlineImage", pos),
  },
  {
    id: "audio",
    label: t(props.locale, "editorToolAudio"),
    keywords: "audio music sound mp3 音频 音乐 播放",
    icon: Music,
    run: (_ed, pos) => emit("pickInlineAudio", pos),
  },
  {
    id: "video",
    label: t(props.locale, "editorToolVideo"),
    keywords: "video mp4 movie clip 视频 播放",
    icon: Film,
    run: (_ed, pos) => emit("pickInlineVideo", pos),
  },
  {
    id: "details",
    label: t(props.locale, "editorToolDetails"),
    keywords: "details collapse fold accordion 折叠 展开",
    icon: ChevronsUpDown,
    run: (ed) =>
      ed
        .chain()
        .focus()
        .setDetails({ summary: t(props.locale, "editorDetailsSummary") })
        .run(),
  },
  {
    id: "tabs",
    label: t(props.locale, "editorToolTabs"),
    keywords: "tabs tab switch 标签 页签 切换",
    icon: PanelTop,
    run: (ed) => ed.chain().focus().setTabs(["Tab 1", "Tab 2"]).run(),
  },
  {
    id: "columns-2",
    label: `${t(props.locale, "editorToolColumns")} · ${t(props.locale, "editorColumnsTwo")}`,
    keywords: "columns column grid layout 2cols 分栏 多栏 双栏",
    icon: Columns2,
    run: (ed) => ed.chain().focus().setColumns(2).run(),
  },
  {
    id: "columns-3",
    label: `${t(props.locale, "editorToolColumns")} · ${t(props.locale, "editorColumnsThree")}`,
    keywords: "columns column grid layout 3cols 分栏 多栏 三栏",
    icon: Columns3,
    run: (ed) => ed.chain().focus().setColumns(3).run(),
  },
  {
    id: "table",
    label: t(props.locale, "editorToolTable"),
    keywords: "table grid 表格",
    icon: Table,
    run: (ed) => ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    id: "hr",
    label: t(props.locale, "editorToolDivider"),
    keywords: "hr rule divider 分隔线",
    icon: Minus,
    run: (ed) => ed.chain().focus().setHorizontalRule().run(),
  },
]);

const filteredSlashItems = computed(() => {
  const q = slash.value?.query.trim().toLowerCase() ?? "";
  if (!q) return slashItems.value;
  return slashItems.value.filter(
    (item) => item.label.toLowerCase().includes(q) || item.keywords.toLowerCase().includes(q),
  );
});

function isMarkActive(name: string): boolean {
  void props.selectionTick;
  return Boolean(props.editor?.isActive(name));
}

function updateMenus() {
  const ed = props.editor;
  if (!ed || props.disabled || linkOpen.value || !ed.isEditable || !ed.isFocused || !ed.view?.dom) {
    bubble.value = null;
    slash.value = null;
    return;
  }

  const { selection } = ed.state;
  const { from, to, empty, $from } = selection;

  if (!empty && !ed.isActive("codeBlock")) {
    slash.value = null;
    try {
      const start = ed.view.coordsAtPos(from);
      const end = ed.view.coordsAtPos(to);
      const left = Math.min(start.left, end.left);
      const top = Math.min(start.top, end.top);
      const right = Math.max(start.right, end.right);
      const bottom = Math.max(start.bottom, end.bottom);
      const anchorRect = new DOMRect(
        left,
        top,
        Math.max(1, right - left),
        Math.max(1, bottom - top),
      );
      const size = {
        width: bubbleRef.value?.offsetWidth || 280,
        height: bubbleRef.value?.offsetHeight || 44,
      };
      bubble.value = computeFloatingPosition(anchorRect, size, {
        placement: "top-center",
        gap: 8,
        padding: 12,
        respectHeader: true,
      });
    } catch {
      bubble.value = null;
    }
    return;
  }

  bubble.value = null;

  if (empty && $from.parent.type.name === "paragraph") {
    const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
    const match = /(?:^|\s)\/([^\s/]*)$/.exec(textBefore);
    if (match) {
      const query = match[1] ?? "";
      const slashFrom = from - query.length - 1;
      try {
        const coords = ed.view.coordsAtPos(from);
        const anchorRect = new DOMRect(
          coords.left,
          coords.top,
          Math.max(1, coords.right - coords.left),
          Math.max(1, coords.bottom - coords.top),
        );
        const size = {
          width: slashRef.value?.offsetWidth || 240,
          height: slashRef.value?.offsetHeight || 280,
        };
        const pos = computeFloatingPosition(anchorRect, size, {
          placement: "bottom-start-flip",
          gap: 6,
          padding: 12,
          respectHeader: true,
        });
        if (!slash.value || slash.value.query !== query) {
          slashIndex.value = 0;
        }
        slash.value = { ...pos, from: slashFrom, to: from, query };
        return;
      } catch {
        slash.value = null;
        return;
      }
    }
  }
  slash.value = null;
}

function scheduleUpdate() {
  if (!import.meta.client) return;
  if (rafId !== null) cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(() => {
    rafId = null;
    updateMenus();
  });
}

function scrollActiveSlashOptionIntoView() {
  void nextTick(() => {
    slashRef.value
      ?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  });
}

function executeSlashItem(item: SlashItem) {
  const ed = props.editor;
  const active = slash.value;
  if (!ed || !active) return;
  ed.chain().focus().deleteRange({ from: active.from, to: active.to }).run();
  slash.value = null;
  item.run(ed, active.from);
}

function openLinkDialog() {
  const ed = props.editor;
  if (!ed) return;
  linkUrl.value = String(ed.getAttributes("link").href ?? "");
  linkError.value = null;
  bubble.value = null;
  slash.value = null;
  linkOpen.value = true;
}

function handleEditorKeyDown(event: KeyboardEvent): boolean {
  if (event.isComposing || event.keyCode === 229) return false;
  if (event.key === "Escape" && (slash.value || bubble.value)) {
    event.preventDefault();
    slash.value = null;
    bubble.value = null;
    return true;
  }
  if (!slash.value) return false;
  const items = filteredSlashItems.value;
  if (items.length === 0) return false;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    slashIndex.value = (slashIndex.value + 1) % items.length;
    scrollActiveSlashOptionIntoView();
    return true;
  }
  if (event.key === "ArrowUp") {
    event.preventDefault();
    slashIndex.value = (slashIndex.value - 1 + items.length) % items.length;
    scrollActiveSlashOptionIntoView();
    return true;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    const chosen = items[slashIndex.value % items.length];
    if (chosen) executeSlashItem(chosen);
    return true;
  }
  return false;
}

async function handleSaveLink() {
  const ed = props.editor;
  if (!ed) return;
  const clean = linkUrl.value.trim();
  if (!clean) {
    linkOpen.value = false;
    await nextTick();
    ed.chain().focus().extendMarkRange("link").unsetLink().run();
    return;
  }
  if (!isSafeLinkUrl(clean)) {
    linkError.value = t(props.locale, "letterWebsiteInvalid");
    return;
  }
  linkOpen.value = false;
  await nextTick();
  ed.chain().focus().extendMarkRange("link").setLink({ href: clean }).run();
}

async function handleRemoveLink() {
  const ed = props.editor;
  linkOpen.value = false;
  if (!ed) return;
  await nextTick();
  ed.chain().focus().extendMarkRange("link").unsetLink().run();
}

watch(
  () => [props.editor, props.disabled, linkOpen.value],
  () => scheduleUpdate(),
);

onBeforeUnmount(() => {
  if (rafId !== null) cancelAnimationFrame(rafId);
});

defineExpose<EditorMenusHandle>({
  scheduleUpdate,
  handleEditorKeyDown,
  openLinkDialog,
});
</script>

<template>
  <div>
    <Teleport v-if="(bubble && editor) || (slash && filteredSlashItems.length > 0)" to="body">
      <div
        v-if="bubble && editor"
        ref="bubbleRef"
        class="fixed z-(--z-popover) max-w-[calc(100vw-24px)] bg-paper border border-hairline rounded-[3px] p-1 shadow-(--popover-shadow) flex flex-wrap items-center gap-1"
        :style="{ left: `${bubble.left}px`, top: `${bubble.top}px` }"
        role="toolbar"
        :aria-label="t(locale, 'editorBubbleToolbar')"
      >
        <button
          type="button"
          :class="EDITOR_UI.bubbleButton"
          :aria-label="t(locale, 'editorToolBold')"
          :title="t(locale, 'editorToolBold')"
          :aria-pressed="isMarkActive('bold')"
          @mousedown.prevent
          @click="editor.chain().focus().toggleBold().run()"
        >
          <Bold :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        </button>
        <button
          type="button"
          :class="EDITOR_UI.bubbleButton"
          :aria-label="t(locale, 'editorToolItalic')"
          :title="t(locale, 'editorToolItalic')"
          :aria-pressed="isMarkActive('italic')"
          @mousedown.prevent
          @click="editor.chain().focus().toggleItalic().run()"
        >
          <Italic :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        </button>
        <button
          type="button"
          :class="EDITOR_UI.bubbleButton"
          :aria-label="isZh ? '下划线' : 'Underline'"
          :title="isZh ? '下划线' : 'Underline'"
          :aria-pressed="isMarkActive('underline')"
          @mousedown.prevent
          @click="editor.chain().focus().toggleUnderline().run()"
        >
          <Underline :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        </button>
        <button
          type="button"
          :class="EDITOR_UI.bubbleButton"
          :aria-label="t(locale, 'editorToolStrike')"
          :title="t(locale, 'editorToolStrike')"
          :aria-pressed="isMarkActive('strike')"
          @mousedown.prevent
          @click="editor.chain().focus().toggleStrike().run()"
        >
          <Strikethrough :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        </button>
        <button
          type="button"
          :class="EDITOR_UI.bubbleButton"
          :aria-label="isZh ? '高亮' : 'Highlight'"
          :title="isZh ? '高亮' : 'Highlight'"
          :aria-pressed="isMarkActive('highlight')"
          @mousedown.prevent
          @click="editor.chain().focus().toggleHighlight().run()"
        >
          <Highlighter :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        </button>
        <button
          type="button"
          :class="EDITOR_UI.bubbleButton"
          :aria-label="t(locale, 'editorToolCode')"
          :title="t(locale, 'editorToolCode')"
          :aria-pressed="isMarkActive('code')"
          @mousedown.prevent
          @click="editor.chain().focus().toggleCode().run()"
        >
          <Code :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        </button>
        <button
          type="button"
          :class="EDITOR_UI.bubbleButton"
          :aria-label="t(locale, 'editorToolLink')"
          :title="t(locale, 'editorToolLink')"
          :aria-pressed="isMarkActive('link')"
          @mousedown.prevent
          @click="openLinkDialog"
        >
          <Link2 :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        </button>
      </div>

      <div
        v-if="slash && filteredSlashItems.length > 0"
        ref="slashRef"
        class="fixed z-(--z-popover) max-w-[calc(100vw-24px)] bg-paper border border-hairline rounded-[3px] p-1 shadow-(--popover-shadow) grid gap-0.5 min-w-[220px] max-h-[280px] overflow-y-auto"
        :style="{ left: `${slash.left}px`, top: `${slash.top}px` }"
        role="listbox"
        :aria-label="t(locale, 'editorBodyPlaceholder')"
      >
        <button
          v-for="(item, idx) in filteredSlashItems"
          :key="item.id"
          type="button"
          role="option"
          class="flex items-center gap-2 px-2.5 py-1.5 border-0 rounded-[2px] text-start text-ink font-sans font-ui-regular text-[14px] leading-[1.45] hover:bg-inset aria-selected:bg-inset"
          :aria-selected="idx === slashIndex % filteredSlashItems.length"
          @mousedown.prevent
          @mouseenter="slashIndex = idx"
          @click="executeSlashItem(item)"
        >
          <component
            :is="item.icon"
            :size="15"
            :stroke-width="1.65"
            class="shrink-0"
            aria-hidden="true"
          />
          <span>{{ item.label }}</span>
        </button>
      </div>
    </Teleport>

    <Dialog
      :open="linkOpen"
      :title="t(locale, 'editorToolLink')"
      initial-focus-selector="#editor-link-url"
      @close="linkOpen = false"
    >
      <form class="grid gap-4 content-start" novalidate @submit.prevent="void handleSaveLink()">
        <Field :label="t(locale, 'editorToolLink')" html-for="editor-link-url" :error="linkError">
          <input
            id="editor-link-url"
            v-model="linkUrl"
            type="url"
            placeholder="https://example.com"
            :aria-invalid="linkError ? 'true' : undefined"
            @input="linkError = null"
          >
        </Field>
        <div class="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="primary">{{ t(locale, "save") }}</Button>
          <Button v-if="isMarkActive('link')" tone="error" @click="void handleRemoveLink()">
            {{ t(locale, "remove") }}
          </Button>
          <Button @click="linkOpen = false">
            {{ t(locale, "cancel") }}
          </Button>
        </div>
      </form>
    </Dialog>
  </div>
</template>
