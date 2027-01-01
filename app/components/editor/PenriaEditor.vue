<script setup lang="ts">
import { Icon, IconButton, Select, UiProvider } from "@penria/ui";
import type { Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/vue-3";
import { type FunctionalComponent, h, onBeforeUnmount, watch } from "vue";
import { EMPTY_PENRIA_DOC, normalizePenriaDoc } from "#shared/editor/tiptap";
import type { TiptapDoc } from "#shared/schema";
import {
  createPenriaEditorExtensions,
  type EditorUiStrings,
  type RichMediaAsset,
  type RichNodeLabels,
} from "~/lib/editor/extensions";
import { DEFAULT_RICH_NODE_LABELS } from "~/lib/editor/rich-nodes";
import { useSiteStore } from "~/stores/site";
import { uiLabels } from "~/utils/ui-labels";

const props = withDefaults(
  defineProps<{
    content?: TiptapDoc;
    editable?: boolean;
    placeholder?: string;
    ariaLabel?: string;
    codeBlockLabel?: string;
    codeLanguageLabel?: string;
    plainTextLabel?: string;
    richNodeLabels?: Partial<RichNodeLabels>;
    className?: string;
    onKeyDown?: (event: KeyboardEvent, editor: Editor) => boolean;
    onPickMediaAsset?: (
      kind: "audio" | "video" | "image",
      onSelect: (asset: RichMediaAsset) => void,
    ) => void;
  }>(),
  {
    content: undefined,
    editable: true,
    placeholder: undefined,
    ariaLabel: "Article body",
    codeBlockLabel: undefined,
    codeLanguageLabel: undefined,
    plainTextLabel: undefined,
    richNodeLabels: undefined,
    className: undefined,
    onKeyDown: undefined,
    onPickMediaAsset: undefined,
  },
);

const emit = defineEmits<{
  change: [doc: TiptapDoc];
  ready: [editor: Editor | null];
  selectionChange: [editor: Editor];
  focusChange: [focused: boolean, editor: Editor];
  mediaFiles: [files: File[], editor: Editor, position?: number];
  imageFiles: [files: File[], editor: Editor, position?: number];
}>();

function extractMediaFiles(transfer: DataTransfer | null | undefined): File[] {
  if (!transfer?.files?.length) return [];
  return [...transfer.files].filter(
    (file) =>
      file.type.startsWith("image/") ||
      file.type.startsWith("audio/") ||
      file.type.startsWith("video/"),
  );
}

function resolveUiStrings(): EditorUiStrings {
  return {
    placeholder: props.placeholder ?? "Type / to insert a block",
    codeBlockLabel: props.codeBlockLabel ?? "Code",
    codeLanguageLabel: props.codeLanguageLabel ?? "Code language",
    plainTextLabel: props.plainTextLabel ?? "Plain text",
    richNodeLabels: { ...DEFAULT_RICH_NODE_LABELS, ...props.richNodeLabels },
  };
}

let currentUi = resolveUiStrings();
const uiListeners = new Set<() => void>();

function subscribeUi(listener: () => void) {
  uiListeners.add(listener);
  return () => {
    uiListeners.delete(listener);
  };
}

function notifyUi() {
  for (const listener of uiListeners) listener();
}

const initialContent: TiptapDoc = props.content
  ? normalizePenriaDoc(props.content)
  : structuredClone(EMPTY_PENRIA_DOC);

const site = useSiteStore();
const NodeViewProvider: FunctionalComponent = (_, { slots }) =>
  h(UiProvider, { locale: site.locale, labels: uiLabels(site.locale) }, slots);

const extensions = createPenriaEditorExtensions({
  getUi: () => currentUi,
  subscribeUi,
  uiComponents: { Provider: NodeViewProvider, Select, Icon, IconButton },
  onPickMediaAsset: (kind, onSelect) => {
    props.onPickMediaAsset?.(kind, onSelect);
  },
});

const editor = useEditor({
  extensions,
  content: initialContent,
  editable: props.editable,
  editorProps: {
    attributes: () => ({
      class: "prose penria-prose",
      role: "textbox",
      "aria-multiline": "true",
      "aria-label": props.ariaLabel,
    }),
    handleKeyDown: (_view, event) => {
      const instance = editor.value;
      if (!instance || !props.onKeyDown) return false;
      return props.onKeyDown(event, instance);
    },
    handlePaste: (_view, event) => {
      const instance = editor.value;
      const media = extractMediaFiles(event.clipboardData);
      if (!instance || media.length === 0) return false;
      event.preventDefault();
      emit("mediaFiles", media, instance, instance.state.selection.from);
      const images = media.filter((file) => file.type.startsWith("image/"));
      if (images.length > 0) {
        emit("imageFiles", images, instance, instance.state.selection.from);
      }
      return true;
    },
    handleDrop: (view, event, _slice, moved) => {
      if (moved) return false;
      const instance = editor.value;
      const media = extractMediaFiles(event.dataTransfer);
      if (!instance || media.length === 0) return false;
      const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
      event.preventDefault();
      emit("mediaFiles", media, instance, coords?.pos);
      const images = media.filter((file) => file.type.startsWith("image/"));
      if (images.length > 0) {
        emit("imageFiles", images, instance, coords?.pos);
      }
      return true;
    },
  },
  onUpdate: ({ editor: current }) => {
    const normalized = normalizePenriaDoc(current.getJSON());
    emit("change", normalized);
    emit("selectionChange", current);
  },
  onSelectionUpdate: ({ editor: current }) => {
    emit("selectionChange", current);
  },
  onFocus: ({ editor: current }) => {
    emit("focusChange", true, current);
  },
  onBlur: ({ editor: current }) => {
    emit("focusChange", false, current);
  },
});

watch(
  () => props.editable,
  (nextEditable) => {
    if (editor.value && editor.value.isEditable !== nextEditable) {
      editor.value.setEditable(nextEditable, false);
    }
    notifyUi();
  },
);

watch(
  () => [
    props.placeholder,
    props.ariaLabel,
    props.codeBlockLabel,
    props.codeLanguageLabel,
    props.plainTextLabel,
    props.richNodeLabels,
  ],
  () => {
    currentUi = resolveUiStrings();
    notifyUi();
    const instance = editor.value;
    if (!instance || instance.isDestroyed) return;
    instance.view.dom.setAttribute("aria-label", props.ariaLabel);
    instance.view.dispatch(
      instance.state.tr.setMeta("penriaUiSync", true).setMeta("addToHistory", false),
    );
  },
);

watch(
  editor,
  (instance) => {
    emit("ready", instance ?? null);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  uiListeners.clear();
  emit("ready", null);
  editor.value?.destroy();
});
</script>

<template>
  <EditorContent v-if="editor" :editor="editor" :class="className" />
</template>
