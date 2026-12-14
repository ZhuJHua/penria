import type { TiptapDoc } from "@penria/schema";
import type { Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { createElement, useEffect, useMemo, useRef } from "react";
import { EMPTY_PENRIA_DOC, normalizePenriaDoc } from "./doc-utils";
import { createPenriaEditorExtensions } from "./extensions";

export type { Editor } from "@tiptap/core";
export { countDocWords, EMPTY_PENRIA_DOC, normalizePenriaDoc } from "./doc-utils";
export {
  createPenriaEditorExtensions,
  type PenriaEditorExtensionOptions,
} from "./extensions";
export {
  CALLOUT_VARIANTS,
  type CalloutVariant,
  CODE_LANGUAGES,
  type CodeLanguageOption,
} from "./languages";

export interface PenriaEditorProps {
  content?: TiptapDoc;
  onChange?: (doc: TiptapDoc) => void;
  onEditorReady?: (editor: Editor | null) => void;
  onSelectionChange?: (editor: Editor) => void;
  onFocusChange?: (focused: boolean, editor: Editor) => void;
  onKeyDown?: (event: KeyboardEvent, editor: Editor) => boolean;
  onImageFiles?: (files: File[], editor: Editor, position?: number) => void;
  editable?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  codeBlockLabel?: string;
  codeLanguageLabel?: string;
  plainTextLabel?: string;
  className?: string;
}

function extractImageFiles(transfer: DataTransfer | null | undefined): File[] {
  if (!transfer?.files?.length) return [];
  return [...transfer.files].filter((file) => file.type.startsWith("image/"));
}

export function PenriaEditor({
  content,
  onChange,
  onEditorReady,
  onSelectionChange,
  onFocusChange,
  onKeyDown,
  onImageFiles,
  editable = true,
  placeholder,
  ariaLabel = "Article body",
  codeBlockLabel,
  codeLanguageLabel,
  plainTextLabel,
  className,
}: PenriaEditorProps = {}) {
  const callbacksRef = useRef({
    onChange,
    onEditorReady,
    onSelectionChange,
    onFocusChange,
    onKeyDown,
    onImageFiles,
  });
  callbacksRef.current = {
    onChange,
    onEditorReady,
    onSelectionChange,
    onFocusChange,
    onKeyDown,
    onImageFiles,
  };

  const editorRef = useRef<Editor | null>(null);
  const initialContentRef = useRef<TiptapDoc>(
    content ? normalizePenriaDoc(content) : EMPTY_PENRIA_DOC,
  );

  const extensions = useMemo(
    () =>
      createPenriaEditorExtensions({
        placeholder,
        codeBlockLabel,
        codeLanguageLabel,
        plainTextLabel,
      }),
    [placeholder, codeBlockLabel, codeLanguageLabel, plainTextLabel],
  );

  const editor = useEditor(
    {
      extensions,
      content: initialContentRef.current,
      editable,
      immediatelyRender: false,
      editorProps: {
        attributes: {
          class: "prose penria-prose",
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": ariaLabel,
        },
        handleKeyDown: (_view, event) => {
          const instance = editorRef.current;
          if (!instance || !callbacksRef.current.onKeyDown) return false;
          return callbacksRef.current.onKeyDown(event, instance);
        },
        handlePaste: (_view, event) => {
          const instance = editorRef.current;
          const images = extractImageFiles(event.clipboardData);
          if (!instance || images.length === 0 || !callbacksRef.current.onImageFiles) return false;
          event.preventDefault();
          callbacksRef.current.onImageFiles(images, instance, instance.state.selection.from);
          return true;
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved) return false;
          const instance = editorRef.current;
          const images = extractImageFiles(event.dataTransfer);
          if (!instance || images.length === 0 || !callbacksRef.current.onImageFiles) return false;
          event.preventDefault();
          const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
          callbacksRef.current.onImageFiles(images, instance, coords?.pos);
          return true;
        },
      },
      onUpdate: ({ editor: current }) => {
        const normalized = normalizePenriaDoc(current.getJSON());
        initialContentRef.current = normalized;
        callbacksRef.current.onChange?.(normalized);
        callbacksRef.current.onSelectionChange?.(current);
      },
      onSelectionUpdate: ({ editor: current }) => {
        callbacksRef.current.onSelectionChange?.(current);
      },
      onFocus: ({ editor: current }) => {
        callbacksRef.current.onFocusChange?.(true, current);
      },
      onBlur: ({ editor: current }) => {
        callbacksRef.current.onFocusChange?.(false, current);
      },
    },
    [extensions],
  );

  editorRef.current = editor;

  useEffect(() => {
    if (editor && editor.isEditable !== editable) {
      editor.setEditable(editable, false);
    }
  }, [editor, editable]);

  useEffect(() => {
    callbacksRef.current.onEditorReady?.(editor);
    return () => {
      callbacksRef.current.onEditorReady?.(null);
    };
  }, [editor]);

  return createElement(EditorContent, { editor, className });
}
