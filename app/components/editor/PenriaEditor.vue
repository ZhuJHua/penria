<script setup lang="ts">
import type { Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/vue-3";
import { onBeforeUnmount, provide, toRef, watch } from "vue";
import { EMPTY_PENRIA_DOC, normalizePenriaDoc } from "#shared/editor/tiptap";
import type { TiptapDoc } from "#shared/schema";
import { editorContextKey, type PickMediaAsset } from "~/lib/editor/context";
import { createPenriaEditorExtensions } from "~/lib/editor/extensions";

const props = withDefaults(
  defineProps<{
    content?: TiptapDoc;
    editable?: boolean;
    placeholder: string;
    label: string;
    onKeyDown?: (event: KeyboardEvent, editor: Editor) => boolean;
    onPickMediaAsset: PickMediaAsset;
  }>(),
  {
    editable: true,
  },
);

const emit = defineEmits<{
  change: [doc: TiptapDoc];
  ready: [editor: Editor | null];
  selectionChange: [editor: Editor];
  focusChange: [focused: boolean, editor: Editor];
  mediaFiles: [files: File[], editor: Editor, position?: number];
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

provide(editorContextKey, {
  editable: toRef(() => props.editable),
  pickMedia: (kind, onSelect) => props.onPickMediaAsset(kind, onSelect),
});

const initialContent: TiptapDoc = props.content
  ? normalizePenriaDoc(props.content)
  : structuredClone(EMPTY_PENRIA_DOC);

const editor = useEditor({
  extensions: createPenriaEditorExtensions(() => props.placeholder),
  content: initialContent,
  editable: props.editable,
  editorProps: {
    attributes: () => ({
      class: "prose penria-prose",
      role: "textbox",
      "aria-multiline": "true",
      "aria-label": props.label,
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
  },
);

watch(
  () => [props.placeholder, props.label],
  () => {
    const instance = editor.value;
    if (!instance || instance.isDestroyed) return;
    instance.view.dom.setAttribute("aria-label", props.label);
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
  emit("ready", null);
  editor.value?.destroy();
});
</script>

<template>
  <EditorContent v-if="editor" :editor="editor" />
</template>
