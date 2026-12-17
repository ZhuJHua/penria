import type { Editor } from "@tiptap/core";
import { nextTick, ref, type ShallowRef } from "vue";
import type { MediaSummary } from "#shared/contracts";
import type { RichMediaAsset } from "~/lib/editor/rich-nodes";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { ALLOWED_AUDIO_MIME, ALLOWED_IMAGE_MIME, ALLOWED_VIDEO_MIME } from "~/utils/format";

export type EditorMediaKind = "image" | "audio" | "video";

export function insertMediaIntoEditor(
  instance: Editor,
  media: MediaSummary,
  kind: EditorMediaKind,
  position?: number,
) {
  const targetPos = position ?? instance.state.selection.from;
  const safePos = Math.min(Math.max(1, targetPos), instance.state.doc.content.size);
  if (kind === "audio") {
    instance
      .chain()
      .focus()
      .setTextSelection(safePos)
      .setAudio({
        src: media.url,
        mediaId: media.id,
        name: media.originalName,
        title: media.originalName.replace(/\.[^.]+$/, ""),
      })
      .run();
  } else if (kind === "video") {
    instance
      .chain()
      .focus()
      .setTextSelection(safePos)
      .setVideo({
        src: media.url,
        mediaId: media.id,
        name: media.originalName,
      })
      .run();
  } else {
    instance
      .chain()
      .focus()
      .setTextSelection(safePos)
      .setImage({
        src: media.url,
        mediaId: media.id,
        name: media.originalName,
        alt: media.originalName,
        width: media.width,
        height: media.height,
      })
      .run();
  }
}

export interface UseEditorMediaOptions {
  editor: ShallowRef<Editor | null>;
  onCoverSelected?: (media: MediaSummary) => void;
  onSessionExpired: () => void;
  onUploaded: () => void;
  onUploadError: () => void;
  onBusyChange?: (busy: boolean) => void;
  stopOnFirstError?: boolean;
}

export function useEditorMedia(options: UseEditorMediaOptions) {
  const mediaPickerOpen = ref(false);
  const mediaPickerKind = ref<EditorMediaKind>("image");
  const mediaPickerSession = ref(0);
  let handledSession = 0;
  let mediaPickerPosition: number | undefined;
  let mediaPickerCallback: ((asset: RichMediaAsset) => void) | null = null;
  let mediaPickerForCover = false;

  function openMediaPicker(
    kind: EditorMediaKind,
    opts: {
      position?: number;
      onSelect?: (asset: RichMediaAsset) => void;
      forCover?: boolean;
    } = {},
  ) {
    mediaPickerSession.value += 1;
    mediaPickerKind.value = kind;
    mediaPickerPosition = opts.position;
    mediaPickerCallback = opts.onSelect ?? null;
    mediaPickerForCover = Boolean(opts.forCover);
    mediaPickerOpen.value = true;
  }

  function closeMediaPicker() {
    mediaPickerOpen.value = false;
    mediaPickerForCover = false;
    mediaPickerCallback = null;
    mediaPickerPosition = undefined;
  }

  function handleMediaSelected(media: MediaSummary) {
    if (!mediaPickerOpen.value || handledSession === mediaPickerSession.value) return;
    handledSession = mediaPickerSession.value;
    const forCover = mediaPickerForCover;
    const cb = mediaPickerCallback;
    const kind = mediaPickerKind.value;
    const position = mediaPickerPosition;
    // Close modal before focusing the editor so <dialog> inertness is lifted first.
    closeMediaPicker();

    if (forCover) {
      options.onCoverSelected?.(media);
      return;
    }
    if (cb) {
      void nextTick(() => {
        cb({
          url: media.url,
          id: media.id,
          originalName: media.originalName,
          width: media.width,
          height: media.height,
        });
      });
      return;
    }
    void nextTick(() => {
      if (options.editor.value) {
        insertMediaIntoEditor(options.editor.value, media, kind, position);
      }
    });
  }

  async function uploadAndInsertMedia(files: File[], instance: Editor, position?: number) {
    const valid = files.filter(
      (file) =>
        ALLOWED_IMAGE_MIME.has(file.type) ||
        ALLOWED_AUDIO_MIME.has(file.type) ||
        ALLOWED_VIDEO_MIME.has(file.type),
    );
    if (valid.length === 0) {
      options.onUploadError();
      return;
    }

    options.onBusyChange?.(true);
    let targetPos = position ?? instance.state.selection.from;
    let uploadedCount = 0;
    try {
      for (const file of valid) {
        try {
          const media = await adminApi.uploadMedia(file);
          const kind: EditorMediaKind = ALLOWED_AUDIO_MIME.has(file.type)
            ? "audio"
            : ALLOWED_VIDEO_MIME.has(file.type)
              ? "video"
              : "image";
          insertMediaIntoEditor(instance, media, kind, targetPos);
          targetPos = instance.state.selection.from;
          uploadedCount++;
        } catch (err) {
          if (err instanceof AdminApiError && err.status === 401) {
            options.onSessionExpired();
            return;
          }
          options.onUploadError();
          if (options.stopOnFirstError) return;
        }
      }
      if (uploadedCount > 0) options.onUploaded();
    } finally {
      options.onBusyChange?.(false);
    }
  }

  return {
    mediaPickerOpen,
    mediaPickerKind,
    mediaPickerSession,
    openMediaPicker,
    closeMediaPicker,
    handleMediaSelected,
    uploadAndInsertMedia,
  };
}
