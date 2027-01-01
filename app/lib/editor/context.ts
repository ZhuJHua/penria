import { type InjectionKey, inject, type Ref } from "vue";

export type EditorMediaKind = "image" | "audio" | "video";

export interface EditorMediaAsset {
  url: string;
  id: string;
  originalName: string;
  width?: number | null;
  height?: number | null;
}

export type PickMediaAsset = (
  kind: EditorMediaKind,
  onSelect: (asset: EditorMediaAsset) => void,
) => void;

/** What PenriaEditor gives its node views. Tiptap's own `isEditable` is not reactive. */
export interface EditorContext {
  editable: Readonly<Ref<boolean>>;
  pickMedia: PickMediaAsset;
}

export const editorContextKey: InjectionKey<EditorContext> = Symbol("PenriaEditor");

export function useEditorContext(): EditorContext {
  return inject(editorContextKey)!;
}
