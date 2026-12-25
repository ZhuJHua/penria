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
} from "lucide-vue-next";
import { type Component, computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import type { CalloutVariant } from "#shared/editor/tiptap";
import { type Locale, t } from "#shared/i18n";
import { Button } from "~/components/ui";
import { computeFloatingPosition } from "~/utils/floating";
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

interface InsertMenuItem {
  id: string;
  label: string;
  icon: Component;
  run: () => void;
}

const calloutMenuOpen = ref(false);
const calloutTriggerRef = ref<HTMLButtonElement | null>(null);
const calloutMenuRef = ref<HTMLDivElement | null>(null);
const calloutPos = ref<{ left: number; top: number }>({ left: 0, top: 0 });

const insertMenuOpen = ref(false);
const insertTriggerRef = ref<HTMLButtonElement | null>(null);
const insertMenuRef = ref<HTMLDivElement | null>(null);
const insertPos = ref<{ left: number; top: number }>({ left: 0, top: 0 });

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
  const raw = (event.target as HTMLInputElement).value;
  const value = raw.trim() ? raw : null;
  props.editor?.chain().updateAttributes("codeBlock", { filename: value }).run();
}

function insertCallout(variant: CalloutVariant) {
  calloutMenuOpen.value = false;
  insertMenuOpen.value = false;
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

const calloutOptions: { variant: CalloutVariant; label: string }[] = [
  { variant: "info", label: "NOTE · Info" },
  { variant: "tip", label: "TIP" },
  { variant: "warning", label: "WARNING" },
  { variant: "danger", label: "DANGER" },
];

const insertMenuItems = computed<InsertMenuItem[]>(() => [
  {
    id: "code",
    label: t(props.locale, "editorToolCodeBlock"),
    icon: Code2,
    run: () => props.editor?.chain().focus().toggleCodeBlock().run(),
  },
  {
    id: "callout-info",
    label: `${t(props.locale, "editorToolCallout")} · NOTE`,
    icon: Info,
    run: () => insertCallout("info"),
  },
  {
    id: "callout-tip",
    label: `${t(props.locale, "editorToolCallout")} · TIP`,
    icon: Info,
    run: () => insertCallout("tip"),
  },
  {
    id: "callout-warning",
    label: `${t(props.locale, "editorToolCallout")} · WARNING`,
    icon: Info,
    run: () => insertCallout("warning"),
  },
  {
    id: "callout-danger",
    label: `${t(props.locale, "editorToolCallout")} · DANGER`,
    icon: Info,
    run: () => insertCallout("danger"),
  },
  {
    id: "math-inline",
    label: isZh.value ? "行内公式 ($…$)" : "Inline math ($…$)",
    icon: Sigma,
    run: insertInlineMath,
  },
  {
    id: "math-block",
    label: isZh.value ? "块级公式 (KaTeX)" : "Math block (KaTeX)",
    icon: SquareSigma,
    run: insertBlockMath,
  },
  {
    id: "mermaid",
    label: isZh.value ? "Mermaid 图表" : "Mermaid diagram",
    icon: Workflow,
    run: insertMermaid,
  },
  {
    id: "audio",
    label: t(props.locale, "editorToolAudio"),
    icon: Music,
    run: () => triggerMedia("audio"),
  },
  {
    id: "video",
    label: t(props.locale, "editorToolVideo"),
    icon: Film,
    run: () => triggerMedia("video"),
  },
  {
    id: "details",
    label: t(props.locale, "editorToolDetails"),
    icon: ChevronsUpDown,
    run: () =>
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
    run: () => props.editor?.chain().focus().setTabs(["Tab 1", "Tab 2"]).run(),
  },
  {
    id: "columns-2",
    label: `${t(props.locale, "editorToolColumns")} · ${t(props.locale, "editorColumnsTwo")}`,
    icon: Columns2,
    run: () => props.editor?.chain().focus().setColumns(2).run(),
  },
  {
    id: "columns-3",
    label: `${t(props.locale, "editorToolColumns")} · ${t(props.locale, "editorColumnsThree")}`,
    icon: Columns3,
    run: () => props.editor?.chain().focus().setColumns(3).run(),
  },
  {
    id: "table",
    label: t(props.locale, "editorToolTable"),
    icon: Table,
    run: () =>
      props.editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    id: "divider",
    label: t(props.locale, "editorToolDivider"),
    icon: Minus,
    run: () => props.editor?.chain().focus().setHorizontalRule().run(),
  },
]);

function positionMenu(
  trigger: HTMLElement | null,
  menu: HTMLElement | null,
  fallback: { width: number; height: number },
) {
  if (!trigger) return { left: 12, top: 12 };
  const size = menu
    ? { width: menu.offsetWidth || fallback.width, height: menu.offsetHeight || fallback.height }
    : fallback;
  return computeFloatingPosition(trigger.getBoundingClientRect(), size, {
    placement: "bottom-start-flip",
    gap: 4,
    padding: 12,
    respectHeader: true,
  });
}

function syncOpenMenus() {
  if (calloutMenuOpen.value) {
    calloutPos.value = positionMenu(calloutTriggerRef.value, calloutMenuRef.value, {
      width: 192,
      height: 168,
    });
  }
  if (insertMenuOpen.value) {
    insertPos.value = positionMenu(insertTriggerRef.value, insertMenuRef.value, {
      width: 224,
      height: 320,
    });
  }
}

async function toggleCalloutMenu() {
  insertMenuOpen.value = false;
  calloutMenuOpen.value = !calloutMenuOpen.value;
  if (!calloutMenuOpen.value) return;
  calloutPos.value = positionMenu(calloutTriggerRef.value, null, { width: 192, height: 168 });
  await nextTick();
  syncOpenMenus();
}

async function toggleInsertMenu() {
  calloutMenuOpen.value = false;
  insertMenuOpen.value = !insertMenuOpen.value;
  if (!insertMenuOpen.value) return;
  insertPos.value = positionMenu(insertTriggerRef.value, null, { width: 224, height: 320 });
  await nextTick();
  syncOpenMenus();
}

function closeMenus(restoreFocus?: "callout" | "insert") {
  calloutMenuOpen.value = false;
  insertMenuOpen.value = false;
  if (restoreFocus === "callout") calloutTriggerRef.value?.focus();
  if (restoreFocus === "insert") insertTriggerRef.value?.focus();
}

function handleMenuKeyDown(event: KeyboardEvent, which: "callout" | "insert") {
  const menu = which === "callout" ? calloutMenuRef.value : insertMenuRef.value;
  if (event.key === "Escape") {
    event.preventDefault();
    closeMenus(which);
    return;
  }
  if (!menu) return;
  const items = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];
  if (items.length === 0) return;
  const current = items.indexOf(document.activeElement as HTMLButtonElement);
  let nextIdx: number | null = null;
  if (event.key === "ArrowDown") nextIdx = current < 0 ? 0 : (current + 1) % items.length;
  else if (event.key === "ArrowUp")
    nextIdx = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
  else if (event.key === "Home") nextIdx = 0;
  else if (event.key === "End") nextIdx = items.length - 1;
  if (nextIdx === null) return;
  event.preventDefault();
  items[nextIdx]?.focus();
  items[nextIdx]?.scrollIntoView({ block: "nearest" });
}

function handleTriggerKeyDown(event: KeyboardEvent, which: "callout" | "insert") {
  if (event.key === "Escape" && (calloutMenuOpen.value || insertMenuOpen.value)) {
    event.preventDefault();
    closeMenus(which);
    return;
  }
  if (event.key === "ArrowDown") {
    event.preventDefault();
    const openMenu = which === "callout" ? toggleCalloutMenu : toggleInsertMenu;
    const isOpen = which === "callout" ? calloutMenuOpen.value : insertMenuOpen.value;
    void (isOpen ? Promise.resolve() : openMenu()).then(() => {
      const menu = which === "callout" ? calloutMenuRef.value : insertMenuRef.value;
      menu?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    });
  }
}

function runInsertItem(item: InsertMenuItem) {
  insertMenuOpen.value = false;
  item.run();
}

function onDocumentPointerDown(event: PointerEvent) {
  const target = event.target as Node | null;
  if (
    calloutMenuOpen.value &&
    !calloutTriggerRef.value?.contains(target) &&
    !calloutMenuRef.value?.contains(target)
  ) {
    calloutMenuOpen.value = false;
  }
  if (
    insertMenuOpen.value &&
    !insertTriggerRef.value?.contains(target) &&
    !insertMenuRef.value?.contains(target)
  ) {
    insertMenuOpen.value = false;
  }
}

function onGlobalKeyDown(event: KeyboardEvent) {
  if (event.key !== "Escape") return;
  if (calloutMenuOpen.value) {
    event.preventDefault();
    closeMenus("callout");
  } else if (insertMenuOpen.value) {
    event.preventDefault();
    closeMenus("insert");
  }
}

onMounted(() => {
  document.addEventListener("pointerdown", onDocumentPointerDown);
  document.addEventListener("keydown", onGlobalKeyDown);
  window.addEventListener("scroll", syncOpenMenus, { passive: true, capture: true });
  window.addEventListener("resize", syncOpenMenus);
});

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", onDocumentPointerDown);
  document.removeEventListener("keydown", onGlobalKeyDown);
  window.removeEventListener("scroll", syncOpenMenus, { capture: true });
  window.removeEventListener("resize", syncOpenMenus);
});

const desktopOnlyBtn = `${EDITOR_UI.toolButton} hidden md:inline-flex`;
const menuItemClass =
  "flex items-center gap-2 w-full min-h-[42px] md:min-h-[36px] px-2.5 py-1.5 border-0 rounded-[2px] bg-transparent text-ink font-sans font-ui-medium text-[14px] leading-[1.45] text-start no-underline transition-colors duration-(--ink-fast) ease-ink hover:not-disabled:bg-inset focus-visible:bg-inset disabled:text-metadata disabled:opacity-65";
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
          :aria-label="t(locale, 'editorToolImage')"
          :title="t(locale, 'editorToolImage')"
          :disabled="!editor || disabled"
          @mousedown.prevent
          @click="triggerMedia('image')"
        >
          <ImagePlus :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        </button>

        <!-- Mobile consolidated block insert trigger -->
        <button
          ref="insertTriggerRef"
          type="button"
          :class="[EDITOR_UI.toolButton, 'md:hidden border-hairline px-2.5']"
          :aria-label="t(locale, 'editorInsertBlock')"
          :title="t(locale, 'editorInsertBlock')"
          :aria-expanded="insertMenuOpen"
          aria-haspopup="menu"
          :disabled="!editor || disabled"
          @mousedown.prevent
          @click="void toggleInsertMenu()"
          @keydown="handleTriggerKeyDown($event, 'insert')"
        >
          <Plus :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
          <span class="text-[13px] whitespace-nowrap">{{ t(locale, "editorInsertBlock") }}</span>
        </button>

        <!-- Desktop block insert buttons -->
        <button
          type="button"
          :class="desktopOnlyBtn"
          :aria-label="t(locale, 'editorToolCodeBlock')"
          :title="t(locale, 'editorToolCodeBlock')"
          :aria-pressed="isCodeBlockActive"
          :disabled="!editor || disabled"
          @mousedown.prevent
          @click="editor?.chain().focus().toggleCodeBlock().run()"
        >
          <Code2 :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        </button>

        <button
          ref="calloutTriggerRef"
          type="button"
          :class="desktopOnlyBtn"
          :aria-label="t(locale, 'editorToolCallout')"
          :title="t(locale, 'editorToolCallout')"
          :aria-pressed="isActive('callout')"
          :aria-expanded="calloutMenuOpen"
          aria-haspopup="menu"
          :disabled="!editor || disabled"
          @mousedown.prevent
          @click="void toggleCalloutMenu()"
          @keydown="handleTriggerKeyDown($event, 'callout')"
        >
          <Info :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
          <ChevronDown :size="12" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        </button>

        <button
          type="button"
          :class="desktopOnlyBtn"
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
          :class="desktopOnlyBtn"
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
          :class="desktopOnlyBtn"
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
          :class="desktopOnlyBtn"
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
          :class="desktopOnlyBtn"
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
          :class="desktopOnlyBtn"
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
          :class="desktopOnlyBtn"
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
          :class="desktopOnlyBtn"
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
          :class="desktopOnlyBtn"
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
          :class="desktopOnlyBtn"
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
        class="fixed inset-x-0 bottom-0 z-(--z-sticky) bg-paper supports-[backdrop-filter]:bg-paper/96 supports-[backdrop-filter]:backdrop-blur-[8px] border-0 border-t border-hairline m-0 px-3 py-2 pb-[calc(8px+env(safe-area-inset-bottom))] shadow-(--popover-shadow) min-w-0 flex flex-wrap items-center gap-2 md:static md:inset-auto md:z-auto md:bg-transparent md:backdrop-blur-none md:px-0 md:py-0 md:pt-2 md:mt-2 md:shadow-none"
        :aria-label="t(locale, 'editorToolCodeBlock')"
      >
        <label :class="EDITOR_UI.meta" for="editor-code-filename">
          {{ isZh ? "文件名" : "Filename" }}
        </label>
        <input
          id="editor-code-filename"
          type="text"
          class="w-[min(260px,100%)] min-w-0 max-w-full min-h-[34px] px-2 py-1 border border-hairline rounded-[2px] bg-paper text-ink font-mono text-[13px] transition-colors duration-(--ink-theme) ease-out focus:border-secondary"
          :placeholder="isZh ? '可选，如 index.ts' : 'Optional, e.g. index.ts'"
          :value="codeFilename"
          :disabled="disabled"
          @input="updateCodeFilename"
        >
      </fieldset>

      <fieldset
        v-if="isTableActive && editor"
        class="fixed inset-x-0 bottom-0 z-(--z-sticky) bg-paper supports-[backdrop-filter]:bg-paper/96 supports-[backdrop-filter]:backdrop-blur-[8px] border-0 border-t border-hairline m-0 px-3 py-2 pb-[calc(8px+env(safe-area-inset-bottom))] shadow-(--popover-shadow) min-w-0 flex flex-wrap items-center gap-2 md:static md:inset-auto md:z-auto md:bg-transparent md:backdrop-blur-none md:px-0 md:py-0 md:pt-2 md:mt-2 md:shadow-none"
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

    <Teleport v-if="calloutMenuOpen || insertMenuOpen" to="body">
      <div
        v-if="calloutMenuOpen"
        ref="calloutMenuRef"
        class="fixed z-(--z-popover) min-w-[180px] max-w-[min(260px,calc(100vw-24px))] p-1 bg-paper border border-hairline rounded-[3px] shadow-(--popover-shadow) grid gap-0.5"
        :style="{ left: `${calloutPos.left}px`, top: `${calloutPos.top}px` }"
        role="menu"
        :aria-label="t(locale, 'editorToolCallout')"
        @keydown="handleMenuKeyDown($event, 'callout')"
      >
        <button
          v-for="opt in calloutOptions"
          :key="opt.variant"
          type="button"
          role="menuitem"
          :class="menuItemClass"
          @mousedown.prevent
          @click="insertCallout(opt.variant)"
        >
          <span class="flex-1 min-w-0 [overflow-wrap:anywhere]">{{ opt.label }}</span>
        </button>
      </div>

      <div
        v-if="insertMenuOpen"
        ref="insertMenuRef"
        class="fixed z-(--z-popover) min-w-[220px] max-w-[min(280px,calc(100vw-24px))] max-h-[min(60dvh,360px)] overflow-y-auto p-1 bg-paper border border-hairline rounded-[3px] shadow-(--popover-shadow) grid gap-0.5"
        :style="{ left: `${insertPos.left}px`, top: `${insertPos.top}px` }"
        role="menu"
        :aria-label="t(locale, 'editorInsertBlock')"
        @keydown="handleMenuKeyDown($event, 'insert')"
      >
        <button
          v-for="item in insertMenuItems"
          :key="item.id"
          type="button"
          role="menuitem"
          :class="menuItemClass"
          @mousedown.prevent
          @click="runInsertItem(item)"
        >
          <component
            :is="item.icon"
            :size="15"
            :stroke-width="1.65"
            class="shrink-0"
            aria-hidden="true"
          />
          <span class="flex-1 min-w-0 [overflow-wrap:anywhere]">{{ item.label }}</span>
        </button>
      </div>
    </Teleport>
  </div>
</template>
