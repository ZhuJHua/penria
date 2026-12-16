<script setup lang="ts">
import "~/assets/css/editor.css";

import type { Editor } from "@tiptap/core";
import {
  ArrowLeft,
  CalendarX2,
  Copy,
  ExternalLink,
  Eye,
  FileCode2,
  MoreHorizontal,
  RotateCcw,
  Save,
  Send,
  SlidersHorizontal,
  Trash2,
  Undo2,
} from "lucide-vue-next";
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import {
  countDocWords,
  EMPTY_PENRIA_DOC,
  normalizePenriaDoc,
  type RichMediaAsset,
} from "#shared/editor/tiptap";
import { t, tf } from "#shared/i18n";
import type { TiptapDoc } from "#shared/schema";
import {
  AdminApiError,
  type AdminPostDetail,
  adminApi,
  type CategoryRecord,
  type CategoryTreeNode,
  extractIdempotencyConflict,
  type MediaSummary,
  type TagRecord,
} from "~/utils/admin-api";
import EditorConfirmDialog from "./EditorConfirmDialog.vue";
import EditorDialog from "./EditorDialog.vue";
import EditorMenus, { type EditorMenusHandle } from "./EditorMenus.vue";
import EditorSessionNotice from "./EditorSessionNotice.vue";
import EditorToolbar from "./EditorToolbar.vue";
import {
  ALLOWED_AUDIO_MIME,
  ALLOWED_IMAGE_MIME,
  ALLOWED_VIDEO_MIME,
  copyToClipboard,
  createIdempotencyKey,
  EDITOR_UI,
  type FeedbackTone,
  fromDatetimeLocal,
  getFieldDescribedBy,
  getRichNodeLabels,
  isScheduledTime,
  isValidSlug,
  toDatetimeLocal,
  useEditorLocale,
  useEditorToast,
} from "./editor-helpers";
import MarkdownDrawer from "./MarkdownDrawer.vue";
import MediaPickerModal from "./MediaPickerModal.vue";
import PostPreviewModal from "./PostPreviewModal.vue";
import PostSettingsDialog, { type PostSettingsValues } from "./PostSettingsDialog.vue";
import { draftProtection, protectionChanged } from "./post-protection";

const LazyPenriaEditor = defineAsyncComponent(() => import("./PenriaEditor.vue"));

interface ManuscriptState extends PostSettingsValues {
  title: string;
  contentJson: TiptapDoc;
}

type SavePhase = "idle" | "saving" | "saved" | "unsaved" | "error";

function extractManuscript(post: AdminPostDetail | null): ManuscriptState {
  if (!post) {
    return {
      title: "",
      slug: "",
      excerpt: "",
      cover: null,
      categoryId: null,
      tags: [],
      publishAt: "",
      visibility: "public",
      passwordProtected: false,
      allowComments: true,
      pinned: false,
      contentJson: structuredClone(EMPTY_PENRIA_DOC),
    };
  }
  const snap = post.draftSnapshot;
  return {
    title: snap?.title ?? post.title,
    slug: snap?.slug ?? post.slug,
    excerpt: snap?.excerpt ?? post.excerpt,
    cover: snap ? post.draftCover : post.cover,
    categoryId: snap ? snap.categoryId : post.categoryId,
    tags: snap ? post.draftTags : post.tags,
    publishAt: toDatetimeLocal(
      snap?.publishedAt !== undefined ? snap.publishedAt : post.publishedAt,
    ),
    ...draftProtection(post),
    allowComments: snap?.allowComments ?? post.allowComments,
    pinned: snap?.pinned ?? post.pinned,
    contentJson: normalizePenriaDoc(snap?.contentJson ?? post.contentJson),
  };
}

const props = withDefaults(
  defineProps<{
    initialPost: AdminPostDetail | null;
    categories: CategoryRecord[];
    categoryTree: CategoryTreeNode[];
    tags: TagRecord[];
    initialPreview?: boolean;
  }>(),
  {
    initialPreview: false,
  },
);

const locale = useEditorLocale();
const { toastState, toast } = useEditorToast();

const postMeta = ref<AdminPostDetail | null>(props.initialPost);
const manuscript = ref<ManuscriptState>(extractManuscript(props.initialPost));
const availableCategories = ref<CategoryRecord[]>([...props.categories]);
const availableCategoryTree = ref<CategoryTreeNode[]>([...props.categoryTree]);
const availableTags = ref<TagRecord[]>([...props.tags]);

const editorKey = ref(0);
const editor = shallowRef<Editor | null>(null);
const selectionTick = ref(0);

const settingsOpen = ref(false);
const previewOpen = ref(props.initialPreview);
const markdownOpen = ref(false);
const publishOpen = ref(false);
const publishTiming = ref<"now" | "schedule">("now");
const scheduleDraft = ref("");
const scheduleError = ref<string | null>(null);
const replaceConfirmOpen = ref(false);
const discardOpen = ref(false);
const withdrawOpen = ref(false);
const deleteOpen = ref(false);
const leaveOpen = ref(false);
const moreMenuOpen = ref(false);

const mediaPickerOpen = ref(false);
const mediaPickerKind = ref<"image" | "audio" | "video">("image");
let mediaPickerPosition: number | undefined;
let mediaPickerCallback: ((asset: RichMediaAsset) => void) | null = null;
let mediaPickerForCover = false;

const savePhase = ref<SavePhase>(props.initialPost ? "saved" : "idle");
const dirty = ref(false);
const conflict = ref(Boolean(props.initialPost?.draftConflict));
const sessionExpired = ref(false);
const actionBusy = ref(false);
const reloading = ref(false);
const reloadGen = ref(0);
const slugError = ref<string | null>(null);
const reviewProtection = ref(false);

const titleRef = ref<HTMLTextAreaElement | null>(null);
const settingsRef = ref<InstanceType<typeof PostSettingsDialog> | null>(null);
const menusRef = ref<EditorMenusHandle | null>(null);
const moreMenuWrapRef = ref<HTMLElement | null>(null);

let protectionSeq = 0;
let pendingPassword: string | null | undefined;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightSave: Promise<AdminPostDetail | null> | null = null;
let actionInFlight = false;
let queuedAgain = false;
let suppressRequeue = false;
let editSeq = 0;
let allowLeave = false;
let leaveTarget = "/admin";
const createKey = createIdempotencyKey();

const richNodeLabels = computed(() => getRichNodeLabels(locale.value));
const stats = computed(() => countDocWords(manuscript.value.contentJson));
const localTimeZone = computed(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "Local");

const isPublished = computed(() => postMeta.value?.status === "published");
const isScheduled = computed(() => postMeta.value?.effectiveStatus === "scheduled");
const hasUnpublished = computed(() =>
  Boolean(isPublished.value && (postMeta.value?.hasUnpublishedChanges || dirty.value)),
);
const canDiscard = computed(() =>
  isPublished.value ? hasUnpublished.value : Boolean(postMeta.value || dirty.value),
);
const categoryName = computed(
  () =>
    availableCategories.value.find((cat) => cat.id === manuscript.value.categoryId)?.name ?? null,
);
const liveSlug = computed(() =>
  isPublished.value && !isScheduled.value && postMeta.value?.slug ? postMeta.value.slug : null,
);

const statusText = computed(() =>
  isScheduled.value
    ? t(locale.value, "adminStatusScheduled")
    : !isPublished.value
      ? t(locale.value, "adminStatusDraft")
      : hasUnpublished.value
        ? t(locale.value, "adminStatusDirty")
        : t(locale.value, "adminStatusPublished"),
);

const statusTone = computed<FeedbackTone | undefined>(() =>
  conflict.value
    ? "error"
    : isScheduled.value
      ? "info"
      : isPublished.value
        ? hasUnpublished.value
          ? "warning"
          : "success"
        : undefined,
);

const saveTone = computed<FeedbackTone | undefined>(() => {
  if (savePhase.value === "saved") return "success";
  if (savePhase.value === "saving") return "info";
  if (savePhase.value === "error") return "error";
  if (savePhase.value === "unsaved") return "warning";
  return undefined;
});

const saveLabel = computed(() => {
  if (savePhase.value === "saving") return t(locale.value, "editorStatusSaving");
  if (savePhase.value === "saved") return t(locale.value, "editorStatusSaved");
  if (savePhase.value === "error") return t(locale.value, "editorStatusError");
  if (savePhase.value === "unsaved") return t(locale.value, "editorStatusUnsaved");
  return "";
});

const publishLabel = computed(() =>
  isScheduled.value
    ? t(locale.value, "editorActionSchedule")
    : isPublished.value
      ? t(locale.value, "editorActionUpdate")
      : t(locale.value, "editorActionPublish"),
);

const hasMoreMenuItems = computed(() =>
  Boolean(
    liveSlug.value || isScheduled.value || isPublished.value || canDiscard.value || postMeta.value,
  ),
);

const menusDisabled = computed(
  () =>
    reloading.value ||
    settingsOpen.value ||
    previewOpen.value ||
    markdownOpen.value ||
    mediaPickerOpen.value ||
    publishOpen.value ||
    replaceConfirmOpen.value ||
    discardOpen.value ||
    withdrawOpen.value ||
    deleteOpen.value ||
    leaveOpen.value,
);

function shouldBlockNavigation(): boolean {
  return !allowLeave && (dirty.value || conflict.value || inFlightSave !== null || actionInFlight);
}

const emit = defineEmits<{ created: [id: string] }>();
const canLeave = () =>
  !shouldBlockNavigation() || window.confirm(t(locale.value, "editorLeaveConfirm"));
onBeforeRouteLeave(canLeave);
onBeforeRouteUpdate(
  (to, from) =>
    to.params.id === from.params.id || to.params.id === postMeta.value?.id || canLeave(),
);

function cancelPendingSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  queuedAgain = false;
  suppressRequeue = true;
}

async function settleInFlightSave() {
  cancelPendingSave();
  if (inFlightSave) {
    await inFlightSave;
  }
}

function resizeTitle() {
  const el = titleRef.value;
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
}

watch(
  () => manuscript.value.title,
  () => {
    void nextTick(resizeTitle);
  },
);

async function handleStaleTags() {
  settingsOpen.value = true;
  try {
    const fresh = await adminApi.getTaxonomy();
    availableCategories.value = fresh.categories;
    availableCategoryTree.value = fresh.categoryTree;
    availableTags.value = fresh.tags;
    const validTagIds = new Set(fresh.tags.map((item) => item.id));
    const validCatIds = new Set(fresh.categories.map((item) => item.id));
    manuscript.value = {
      ...manuscript.value,
      tags: manuscript.value.tags.filter((item) => validTagIds.has(item.id)),
      categoryId:
        manuscript.value.categoryId && validCatIds.has(manuscript.value.categoryId)
          ? manuscript.value.categoryId
          : null,
    };
  } catch {
    // Keep current manuscript if refresh fails.
  }
  toast(t(locale.value, "errorGeneric"), "warning");
}

function showConflict() {
  conflict.value = true;
  savePhase.value = "error";
}

function syncProtection(post: AdminPostDetail, submitted: number) {
  if (protectionSeq !== submitted) return;
  pendingPassword = undefined;
  const next = draftProtection(post);
  manuscript.value = { ...manuscript.value, ...next };
}

function reviewServerProtection(post: AdminPostDetail) {
  postMeta.value = post;
  syncProtection(post, protectionSeq);
  showConflict();
  reviewProtection.value = true;
  publishOpen.value = false;
  settingsOpen.value = true;
}

function performSave(
  options: { force?: boolean; allowDuringAction?: boolean } = {},
): Promise<AdminPostDetail | null> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (reviewProtection.value || (conflict.value && !options.force)) {
    return Promise.resolve(null);
  }
  if (actionInFlight && !options.allowDuringAction) {
    if (!suppressRequeue) queuedAgain = true;
    return Promise.resolve(null);
  }
  if (inFlightSave) {
    suppressRequeue = false;
    queuedAgain = true;
    return inFlightSave;
  }

  suppressRequeue = false;
  const run = (async (): Promise<AdminPostDetail | null> => {
    savePhase.value = "saving";
    let latestResult: AdminPostDetail | null = null;
    try {
      do {
        queuedAgain = false;
        const submittedSeq = editSeq;
        const draft = manuscript.value;
        const submittedProtection = protectionSeq;
        const accessPassword = pendingPassword;
        const current = postMeta.value;
        const trimmedSlug = draft.slug.trim().toLowerCase();
        const validSlugValue = trimmedSlug && isValidSlug(trimmedSlug) ? trimmedSlug : undefined;

        if (!current) {
          try {
            const { post, initialVersion, initialDraftVersion } = await adminApi.createPost(
              {
                title: draft.title,
                ...(validSlugValue ? { slug: validSlugValue } : {}),
                excerpt: draft.excerpt,
                coverMediaId: draft.cover?.id ?? null,
                categoryId: draft.categoryId,
                tagIds: draft.tags.map((item) => item.id),
                contentJson: draft.contentJson,
                status: "draft",
                publishedAt: fromDatetimeLocal(draft.publishAt),
                visibility: draft.visibility,
                accessPassword,
                allowComments: draft.allowComments,
                pinned: draft.pinned,
              },
              createKey,
            );
            postMeta.value = post;
            emit("created", post.id);
            if (!trimmedSlug && post.slug && !manuscript.value.slug) {
              manuscript.value = { ...manuscript.value, slug: post.slug };
            }
            const modifiedElsewhere =
              (initialVersion !== undefined && post.version !== initialVersion) ||
              (initialDraftVersion !== undefined && post.draftVersion !== initialDraftVersion);
            if (modifiedElsewhere) {
              const saved = draftProtection(post);
              if (
                saved.visibility !== draft.visibility ||
                saved.passwordProtected !== draft.passwordProtected
              ) {
                reviewServerProtection(post);
              } else {
                showConflict();
              }
              return null;
            }
            latestResult = post;
          } catch (createError) {
            const mismatch = extractIdempotencyConflict(createError);
            if (!mismatch) throw createError;
            const { post: existing, initialVersion, initialDraftVersion } = mismatch;
            postMeta.value = existing;
            emit("created", existing.id);
            dirty.value = true;
            if (!trimmedSlug && existing.slug && !manuscript.value.slug) {
              manuscript.value = { ...manuscript.value, slug: existing.slug };
            }
            const unmodifiedSinceCreate =
              existing.version === initialVersion && existing.draftVersion === initialDraftVersion;
            if (!unmodifiedSinceCreate) {
              const saved = draftProtection(existing);
              if (
                saved.visibility !== draft.visibility ||
                saved.passwordProtected !== draft.passwordProtected
              ) {
                reviewServerProtection(existing);
              } else {
                showConflict();
              }
              return null;
            }
            conflict.value = false;
            if (!suppressRequeue) {
              savePhase.value = "saving";
              queuedAgain = true;
              continue;
            }
            return existing;
          }
        } else {
          const base = options.force ? (await adminApi.getPost(current.id)).post : current;
          if (options.force && protectionChanged(current, base)) {
            reviewServerProtection(base);
            return null;
          }
          const { post } = await adminApi.savePostDraft(current.id, {
            title: draft.title,
            ...(validSlugValue ? { slug: validSlugValue } : {}),
            excerpt: draft.excerpt,
            coverMediaId: draft.cover?.id ?? null,
            categoryId: draft.categoryId,
            tagIds: draft.tags.map((item) => item.id),
            contentJson: draft.contentJson,
            publishedAt: fromDatetimeLocal(draft.publishAt),
            visibility: draft.visibility,
            accessPassword,
            allowComments: draft.allowComments,
            pinned: draft.pinned,
            expectedDraftVersion: base.draftVersion,
            ...(base.status === "published" ? { expectedVersion: base.version } : {}),
          });
          postMeta.value = post;
          latestResult = post;
        }

        syncProtection(latestResult, submittedProtection);
        conflict.value = false;
        sessionExpired.value = false;
        if (!trimmedSlug || validSlugValue) slugError.value = null;
        if (editSeq === submittedSeq) {
          dirty.value = false;
          savePhase.value = "saved";
        } else if (!suppressRequeue) {
          savePhase.value = "saving";
          queuedAgain = true;
        }
      } while (queuedAgain);

      return latestResult;
    } catch (error) {
      if (error instanceof AdminApiError) {
        if (error.status === 401) {
          sessionExpired.value = true;
          savePhase.value = "error";
          return null;
        }
        if (error.code === "draft_conflict" || error.code === "version_conflict") {
          showConflict();
          return null;
        }
        if (error.code === "stale_tags") {
          savePhase.value = "error";
          void handleStaleTags();
          return null;
        }
        if (error.code === "stale_media") {
          savePhase.value = "error";
          toast(error.message, "error");
          return null;
        }
        if (error.code === "invalid_slug") {
          settingsOpen.value = true;
          slugError.value = t(locale.value, "editorMetaSlugHint");
          savePhase.value = "error";
          return null;
        }
        if (error.code === "slug_conflict") {
          settingsOpen.value = true;
          slugError.value = t(locale.value, "slugTaken");
          savePhase.value = "error";
          return null;
        }
      }
      savePhase.value = "error";
      return null;
    } finally {
      inFlightSave = null;
    }
  })();

  inFlightSave = run;
  return run;
}

function queueSave() {
  dirty.value = true;
  suppressRequeue = false;
  if (conflict.value) return;
  savePhase.value = "unsaved";
  if (actionInFlight) {
    queuedAgain = true;
    return;
  }
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void performSave();
  }, 550);
}

function finishAction() {
  actionInFlight = false;
  actionBusy.value = false;
  if (queuedAgain && dirty.value && !conflict.value && !allowLeave) {
    queuedAgain = false;
    queueSave();
  }
}

function patchManuscript(
  patchInput: Partial<ManuscriptState> & { accessPassword?: string | null },
) {
  const { accessPassword, ...patch } = patchInput;
  if (accessPassword !== undefined || patch.visibility !== undefined) protectionSeq++;
  if (accessPassword !== undefined) pendingPassword = accessPassword;
  editSeq += 1;
  manuscript.value = { ...manuscript.value, ...patch };
  if ("slug" in patch) {
    const nextSlug = (patch.slug ?? "").trim().toLowerCase();
    slugError.value =
      nextSlug && !isValidSlug(nextSlug) ? t(locale.value, "editorMetaSlugHint") : null;
  }
  queueSave();
}

function insertMediaIntoEditor(
  instance: Editor,
  media: MediaSummary,
  kind: "image" | "audio" | "video",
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

async function uploadAndInsertMedia(files: File[], instance: Editor, position?: number) {
  const valid = files.filter(
    (file) =>
      ALLOWED_IMAGE_MIME.has(file.type) ||
      ALLOWED_AUDIO_MIME.has(file.type) ||
      ALLOWED_VIDEO_MIME.has(file.type),
  );
  if (valid.length === 0) {
    toast(t(locale.value, "errorGeneric"), "error");
    return;
  }
  let targetPos = position ?? instance.state.selection.from;
  let uploadedCount = 0;
  for (const file of valid) {
    try {
      const media = await adminApi.uploadMedia(file);
      const kind: "image" | "audio" | "video" = ALLOWED_AUDIO_MIME.has(file.type)
        ? "audio"
        : ALLOWED_VIDEO_MIME.has(file.type)
          ? "video"
          : "image";
      insertMediaIntoEditor(instance, media, kind, targetPos);
      targetPos = instance.state.selection.from;
      uploadedCount++;
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        sessionExpired.value = true;
        return;
      }
      toast(t(locale.value, "errorGeneric"), "error");
    }
  }
  if (uploadedCount > 0) toast(t(locale.value, "adminMediaUploaded"), "success");
}

function openMediaPicker(
  kind: "image" | "audio" | "video",
  opts: {
    position?: number;
    onSelect?: (asset: RichMediaAsset) => void;
    forCover?: boolean;
  } = {},
) {
  mediaPickerKind.value = kind;
  mediaPickerPosition = opts.position;
  mediaPickerCallback = opts.onSelect ?? null;
  mediaPickerForCover = Boolean(opts.forCover);
  mediaPickerOpen.value = true;
}

function handleMediaSelected(media: MediaSummary) {
  if (mediaPickerForCover) {
    mediaPickerForCover = false;
    patchManuscript({ cover: media });
    return;
  }
  if (mediaPickerCallback) {
    const cb = mediaPickerCallback;
    mediaPickerCallback = null;
    cb({ url: media.url, id: media.id, originalName: media.originalName });
    return;
  }
  if (editor.value) {
    insertMediaIntoEditor(editor.value, media, mediaPickerKind.value, mediaPickerPosition);
  }
  mediaPickerPosition = undefined;
}

function handleMarkdownImport(doc: TiptapDoc) {
  patchManuscript({ contentJson: normalizePenriaDoc(doc) });
  editorKey.value += 1;
  toast(t(locale.value, "saved"), "success");
}

function handleConfirmLeave() {
  allowLeave = true;
  cancelPendingSave();
  dirty.value = false;
  conflict.value = false;
  leaveOpen.value = false;
  window.location.assign(leaveTarget);
}

function loadManuscript(post: AdminPostDetail) {
  reviewProtection.value = false;
  postMeta.value = post;
  pendingPassword = undefined;
  manuscript.value = extractManuscript(post);
  editorKey.value += 1;
  conflict.value = Boolean(post.draftConflict);
  sessionExpired.value = false;
  slugError.value = null;
  dirty.value = false;
  savePhase.value = "saved";
}

async function handleReloadLatest() {
  if (actionInFlight) return;
  actionInFlight = true;
  actionBusy.value = true;
  reloading.value = true;
  reloadGen.value += 1;
  try {
    const reloadSeq = editSeq;
    await settleInFlightSave();
    const current = postMeta.value;
    if (!current) return;
    const { post } = await adminApi.getPost(current.id);
    if (editSeq !== reloadSeq) {
      showConflict();
      return;
    }
    loadManuscript(post);
    toast(t(locale.value, "saved"), "success");
  } catch (error) {
    if (error instanceof AdminApiError && error.status === 401) {
      sessionExpired.value = true;
    } else {
      toast(t(locale.value, "errorGeneric"), "error");
    }
  } finally {
    reloading.value = false;
    finishAction();
  }
}

function openPublishDialog() {
  if (actionInFlight || conflict.value) return;
  if (!manuscript.value.title.trim()) {
    titleRef.value?.focus();
    toast(t(locale.value, "editorNeedTitleBody"), "error");
    return;
  }
  const trimmedSlug = manuscript.value.slug.trim().toLowerCase();
  if (trimmedSlug && !isValidSlug(trimmedSlug)) {
    settingsOpen.value = true;
    slugError.value = t(locale.value, "editorMetaSlugHint");
    requestAnimationFrame(() => settingsRef.value?.focusSlug());
    return;
  }
  const hasFuture = isScheduledTime(manuscript.value.publishAt);
  publishTiming.value = hasFuture ? "schedule" : "now";
  scheduleDraft.value = manuscript.value.publishAt;
  scheduleError.value = null;
  publishOpen.value = true;
}

async function handlePublish(mode: "now" | "schedule", publishAtLocal: string) {
  if (actionInFlight || conflict.value) return;
  const pastScheduleMsg = t(locale.value, "scheduleTimePast");
  if (mode === "schedule" && !isScheduledTime(publishAtLocal)) {
    scheduleError.value = publishAtLocal.trim()
      ? pastScheduleMsg
      : t(locale.value, "editorMetaScheduleHint");
    requestAnimationFrame(() => document.getElementById("publish-schedule-input")?.focus());
    return;
  }

  scheduleError.value = null;
  actionInFlight = true;
  actionBusy.value = true;
  try {
    await settleInFlightSave();
    if (conflict.value) return;
    let current = postMeta.value;
    if (!current) {
      current = await performSave({ allowDuringAction: true });
      if (!current || conflict.value) return;
    }
    if (mode === "schedule" && !isScheduledTime(publishAtLocal)) {
      scheduleError.value = pastScheduleMsg;
      requestAnimationFrame(() => document.getElementById("publish-schedule-input")?.focus());
      return;
    }
    const submittedSeq = editSeq;
    const draft = manuscript.value;
    const submittedProtection = protectionSeq;
    const accessPassword = pendingPassword;
    const cleanSlug = draft.slug.trim().toLowerCase();
    const targetPublishedAt =
      mode === "schedule"
        ? fromDatetimeLocal(publishAtLocal)
        : current.status === "published" && current.effectiveStatus !== "scheduled"
          ? current.publishedAt
          : null;
    const { post } = await adminApi.publishPost(current.id, {
      title: draft.title.trim(),
      ...(cleanSlug && isValidSlug(cleanSlug) ? { slug: cleanSlug } : {}),
      excerpt: draft.excerpt,
      coverMediaId: draft.cover?.id ?? null,
      categoryId: draft.categoryId,
      tagIds: draft.tags.map((item) => item.id),
      contentJson: draft.contentJson,
      publishedAt: targetPublishedAt,
      ...(mode === "schedule" ? { requireFuture: true } : {}),
      visibility: draft.visibility,
      accessPassword,
      allowComments: draft.allowComments,
      pinned: draft.pinned,
      expectedVersion: current.version,
      expectedDraftVersion: current.draftVersion,
    });
    syncProtection(post, submittedProtection);
    postMeta.value = post;
    conflict.value = false;
    sessionExpired.value = false;
    slugError.value = null;
    publishOpen.value = false;
    toast(
      t(
        locale.value,
        post.effectiveStatus === "scheduled" ? "editorScheduleSuccess" : "editorPublishSuccess",
      ),
      post.effectiveStatus === "scheduled" ? "info" : "success",
    );
    if (editSeq === submittedSeq) {
      manuscript.value = extractManuscript(post);
      dirty.value = false;
      savePhase.value = "saved";
    } else {
      queuedAgain = true;
    }
  } catch (error) {
    if (error instanceof AdminApiError) {
      if (error.status === 401) {
        publishOpen.value = false;
        sessionExpired.value = true;
        return;
      }
      if (error.code === "schedule_time_past") {
        scheduleError.value = pastScheduleMsg;
        requestAnimationFrame(() => document.getElementById("publish-schedule-input")?.focus());
        return;
      }
      if (error.code === "slug_conflict") {
        publishOpen.value = false;
        settingsOpen.value = true;
        slugError.value = t(locale.value, "slugTaken");
        requestAnimationFrame(() => settingsRef.value?.focusSlug());
        return;
      }
      if (error.code === "invalid_slug") {
        publishOpen.value = false;
        settingsOpen.value = true;
        slugError.value = t(locale.value, "editorMetaSlugHint");
        requestAnimationFrame(() => settingsRef.value?.focusSlug());
        return;
      }
      if (error.code === "stale_tags") {
        await handleStaleTags();
        return;
      }
      if (error.code === "version_conflict" || error.code === "draft_conflict") {
        publishOpen.value = false;
        conflict.value = true;
        toast(t(locale.value, "editorConflict"), "error");
        return;
      }
      toast(error.message, "error");
    } else {
      toast(t(locale.value, "errorGeneric"), "error");
    }
  } finally {
    finishAction();
  }
}

async function handleConfirmWithdraw() {
  if (actionInFlight || conflict.value) return;
  actionInFlight = true;
  actionBusy.value = true;
  reloading.value = true;
  try {
    await settleInFlightSave();
    if (conflict.value) return;
    const current = dirty.value ? await performSave({ allowDuringAction: true }) : postMeta.value;
    if (!current || conflict.value) return;
    const submittedSeq = editSeq;
    const { post } = await adminApi.withdrawPost(current.id, {
      expectedVersion: current.version,
      expectedDraftVersion: current.draftVersion,
    });
    if (submittedSeq !== editSeq) {
      showConflict();
      return;
    }
    reloadGen.value += 1;
    loadManuscript(post);
    toast(t(locale.value, "editorWithdrawSuccess"), "info");
  } catch (error) {
    if (error instanceof AdminApiError && error.status === 401) {
      sessionExpired.value = true;
    } else if (error instanceof AdminApiError && error.status === 409) {
      showConflict();
    } else {
      toast(t(locale.value, "errorGeneric"), "error");
    }
  } finally {
    withdrawOpen.value = false;
    reloading.value = false;
    finishAction();
  }
}

async function handleConfirmDiscard() {
  if (actionInFlight) return;
  actionInFlight = true;
  actionBusy.value = true;
  reloadGen.value += 1;
  try {
    await settleInFlightSave();
    const current = postMeta.value;
    if (!current) {
      pendingPassword = undefined;
      manuscript.value = extractManuscript(null);
      editorKey.value += 1;
      dirty.value = false;
      discardOpen.value = false;
      return;
    }

    const result = await adminApi.discardPostDraft(current.id, {
      expectedStatus: current.status === "published" ? "published" : "draft",
      expectedVersion: current.version,
      expectedDraftVersion: current.draftVersion,
    });

    if (result.deleted) {
      dirty.value = false;
      conflict.value = false;
      discardOpen.value = false;
      allowLeave = true;
      window.location.assign("/admin");
      return;
    }

    loadManuscript(result.post);
    discardOpen.value = false;
    toast(t(locale.value, "saved"), "success");
  } catch (error) {
    discardOpen.value = false;
    if (error instanceof AdminApiError && error.status === 401) {
      sessionExpired.value = true;
    } else if (error instanceof AdminApiError && error.status === 409) {
      showConflict();
      toast(t(locale.value, "editorConflict"), "error");
    } else {
      toast(t(locale.value, "errorGeneric"), "error");
    }
  } finally {
    finishAction();
  }
}

async function handleConfirmDelete() {
  const current = postMeta.value;
  if (!current || actionInFlight) return;
  actionInFlight = true;
  actionBusy.value = true;
  try {
    await settleInFlightSave();
    await adminApi.deletePost(current.id);
    deleteOpen.value = false;
    dirty.value = false;
    conflict.value = false;
    allowLeave = true;
    window.location.assign("/admin");
  } catch (error) {
    deleteOpen.value = false;
    if (error instanceof AdminApiError && error.status === 401) {
      sessionExpired.value = true;
    } else {
      toast(t(locale.value, "errorGeneric"), "error");
    }
  } finally {
    finishAction();
  }
}

async function handleCopyLocalDraft() {
  const bodyText = editor.value?.getText() ?? "";
  const combined = `${manuscript.value.title.trim()}\n\n${bodyText}`.trim();
  const ok = await copyToClipboard(combined);
  toast(
    ok ? t(locale.value, "editorConflictCopied") : t(locale.value, "copyFailed"),
    ok ? "success" : "warning",
  );
}

function onGlobalKeyDown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    void performSave();
  }
}

function onVisibilityChange() {
  if (document.hidden && saveTimer) {
    void performSave();
  }
}

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (shouldBlockNavigation()) event.preventDefault();
}

function onDocumentClick(event: MouseEvent) {
  if (
    moreMenuOpen.value &&
    moreMenuWrapRef.value &&
    !moreMenuWrapRef.value.contains(event.target as Node | null)
  ) {
    moreMenuOpen.value = false;
  }

  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey ||
    !shouldBlockNavigation()
  ) {
    return;
  }
  const link =
    event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
  if (
    !link ||
    link.target === "_blank" ||
    link.hasAttribute("download") ||
    link.getAttribute("href")?.startsWith("#") ||
    link.isContentEditable
  ) {
    return;
  }
  event.preventDefault();
  leaveTarget = link.href;
  leaveOpen.value = true;
}

function onWindowResize() {
  resizeTitle();
  menusRef.value?.scheduleUpdate();
}

onMounted(() => {
  resizeTitle();
  document.fonts?.ready.then(resizeTitle);
  window.addEventListener("resize", onWindowResize);
  window.addEventListener("beforeunload", onBeforeUnload);
  document.addEventListener("click", onDocumentClick);
  document.addEventListener("keydown", onGlobalKeyDown);
  document.addEventListener("visibilitychange", onVisibilityChange);
});

onBeforeUnmount(() => {
  window.removeEventListener("resize", onWindowResize);
  window.removeEventListener("beforeunload", onBeforeUnload);
  document.removeEventListener("click", onDocumentClick);
  document.removeEventListener("keydown", onGlobalKeyDown);
  document.removeEventListener("visibilitychange", onVisibilityChange);
  cancelPendingSave();
});
</script>

<template>
  <div>
    <div :class="[EDITOR_UI.desk, 'pb-2 md:pb-3 border-b border-hairline mb-6 md:mb-8']">
      <h1 class="sr-only">{{ t(locale, "editorPageTitle") }}</h1>

      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 mb-2">
        <div class="flex flex-wrap items-center gap-2">
          <a href="/admin" :class="EDITOR_UI.quiet">
            <ArrowLeft :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ t(locale, "navArticles") }}
          </a>
          <span
            class="inline-flex items-center gap-[5px] max-w-full w-fit px-1.5 py-px border border-hairline text-metadata bg-transparent font-sans font-ui-semibold text-[12px] leading-[1.55] [overflow-wrap:anywhere] data-[tone]:border-feedback-line data-[tone]:text-feedback-text data-[tone]:bg-feedback-bg"
            :data-tone="statusTone"
          >
            {{ statusText }}
          </span>
          <span
            v-if="saveLabel"
            :class="[
              EDITOR_UI.meta,
              'inline-flex items-center gap-1.5 data-[tone]:text-feedback-text',
            ]"
            :data-tone="saveTone"
            role="status"
          >
            {{ saveLabel }}
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <button
            v-if="dirty || savePhase === 'error'"
            type="button"
            :class="EDITOR_UI.actionButton"
            :disabled="actionBusy || conflict || savePhase === 'saving'"
            @click="void performSave()"
          >
            <Save :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ t(locale, "saveDraft") }}
          </button>

          <button type="button" :class="EDITOR_UI.actionButton" @click="settingsOpen = true">
            <SlidersHorizontal
              :size="15"
              :stroke-width="1.65"
              class="shrink-0"
              aria-hidden="true"
            />
            {{ t(locale, "editorActionSettings") }}
          </button>

          <button
            type="button"
            :class="EDITOR_UI.actionButton"
            :aria-label="locale === 'zh-CN' ? 'Markdown 导入 / 导出' : 'Markdown'"
            @click="markdownOpen = true"
          >
            <FileCode2 :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            Markdown
          </button>

          <button type="button" :class="EDITOR_UI.actionButton" @click="previewOpen = true">
            <Eye :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ t(locale, "editorActionPreview") }}
          </button>

          <button
            type="button"
            :class="EDITOR_UI.actionButtonPrimary"
            :disabled="conflict || actionBusy"
            @click="openPublishDialog"
          >
            <Send :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ publishLabel }}
          </button>

          <div v-if="hasMoreMenuItems" ref="moreMenuWrapRef" class="relative inline-flex">
            <button
              type="button"
              :class="EDITOR_UI.actionButton"
              :aria-label="t(locale, 'moreActions')"
              :aria-expanded="moreMenuOpen"
              aria-haspopup="menu"
              :disabled="actionBusy"
              @click="moreMenuOpen = !moreMenuOpen"
            >
              <MoreHorizontal :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            </button>
            <div v-if="moreMenuOpen" :class="[EDITOR_UI.menuPanel, 'end-0']" role="menu">
              <a
                v-if="liveSlug"
                :class="EDITOR_UI.menuItem"
                role="menuitem"
                :href="`/posts/${encodeURIComponent(liveSlug)}`"
                target="_blank"
                rel="noopener noreferrer"
                @click="moreMenuOpen = false"
              >
                <ExternalLink :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
                <span class="flex-1 min-w-0 [overflow-wrap:anywhere]">{{
                  t(locale, "editorViewPublished")
                }}</span>
              </a>

              <button
                v-if="isScheduled"
                type="button"
                role="menuitem"
                :class="EDITOR_UI.menuItem"
                :disabled="actionBusy || conflict"
                @click="
                  moreMenuOpen = false;
                  withdrawOpen = true;
                "
              >
                <CalendarX2 :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
                <span class="flex-1 min-w-0 [overflow-wrap:anywhere]">{{
                  t(locale, "editorCancelSchedule")
                }}</span>
              </button>

              <button
                v-else-if="isPublished"
                type="button"
                role="menuitem"
                :class="EDITOR_UI.menuItem"
                :disabled="actionBusy || conflict"
                @click="
                  moreMenuOpen = false;
                  withdrawOpen = true;
                "
              >
                <Undo2 :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
                <span class="flex-1 min-w-0 [overflow-wrap:anywhere]">{{
                  t(locale, "editorActionWithdraw")
                }}</span>
              </button>

              <button
                v-if="canDiscard"
                type="button"
                role="menuitem"
                :class="EDITOR_UI.menuItem"
                :disabled="actionBusy"
                @click="
                  moreMenuOpen = false;
                  discardOpen = true;
                "
              >
                <RotateCcw :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
                <span class="flex-1 min-w-0 [overflow-wrap:anywhere]">{{
                  t(locale, "editorActionDiscard")
                }}</span>
              </button>

              <template v-if="postMeta">
                <hr
                  v-if="liveSlug || isPublished || canDiscard"
                  class="my-1 mx-0.5 border-0 border-t border-hairline"
                >
                <button
                  type="button"
                  role="menuitem"
                  :class="EDITOR_UI.menuItemDanger"
                  data-tone="error"
                  :disabled="actionBusy"
                  @click="
                    moreMenuOpen = false;
                    deleteOpen = true;
                  "
                >
                  <Trash2 :size="15" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
                  <span class="flex-1 min-w-0 [overflow-wrap:anywhere]">{{
                    t(locale, "editorActionDelete")
                  }}</span>
                </button>
              </template>
            </div>
          </div>
        </div>
      </div>

      <EditorToolbar
        :editor="editor"
        :locale="locale"
        :disabled="reloading"
        :selection-tick="selectionTick"
        @open-link="menusRef?.openLinkDialog()"
        @pick-media="(kind, pos) => openMediaPicker(kind, { position: pos })"
      />
    </div>

    <div class="prose-column">
      <div v-if="sessionExpired" class="mb-5">
        <EditorSessionNotice :locale="locale" new-tab />
      </div>

      <div v-if="conflict" :class="[EDITOR_UI.surfaceInset, 'grid gap-4 content-start mb-5']">
        <p :class="EDITOR_UI.feedbackError" data-tone="error" role="alert">
          {{ t(locale, reviewProtection ? "protectionConflict" : "editorConflict") }}
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            :class="EDITOR_UI.button"
            :disabled="actionBusy"
            @click="void handleReloadLatest()"
          >
            {{ t(locale, "editorConflictLoadServer") }}
          </button>
          <button
            type="button"
            :class="EDITOR_UI.button"
            :disabled="actionBusy"
            @click="void handleCopyLocalDraft()"
          >
            <Copy :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ t(locale, "editorConflictCopyMine") }}
          </button>
          <button
            type="button"
            :class="EDITOR_UI.buttonDanger"
            data-tone="error"
            :disabled="actionBusy"
            @click="reviewProtection ? (settingsOpen = true) : (replaceConfirmOpen = true)"
          >
            {{ t(locale, reviewProtection ? "confirmProtection" : "editorConflictReplaceServer") }}
          </button>
        </div>
      </div>

      <label class="sr-only" for="editor-title">
        {{ t(locale, "editorTitlePlaceholder") }}
      </label>
      <textarea
        id="editor-title"
        ref="titleRef"
        :class="EDITOR_UI.titleInput"
        rows="1"
        maxlength="200"
        :disabled="reloading"
        :placeholder="t(locale, 'editorTitlePlaceholder')"
        :value="manuscript.title"
        @input="patchManuscript({ title: ($event.target as HTMLTextAreaElement).value })"
        @keydown.enter="
          if (!$event.isComposing) {
            $event.preventDefault();
            editor?.commands.focus('start');
          }
        "
      />

      <p v-if="stats.wordCount > 0" :class="[EDITOR_UI.meta, 'mb-3']">
        {{
          `${stats.wordCount} · ${tf(locale, "readingMinutes", { minutes: stats.readingTimeMinutes })}`
        }}
      </p>

      <div class="min-h-[45vh]">
        <ClientOnly>
          <LazyPenriaEditor
            :key="editorKey"
            :content="manuscript.contentJson"
            :editable="!reloading"
            :placeholder="t(locale, 'editorBodyPlaceholder')"
            :aria-label="t(locale, 'editorPageTitle')"
            :code-block-label="t(locale, 'editorToolCodeBlock')"
            :code-language-label="t(locale, 'editorCodeLanguage')"
            :plain-text-label="t(locale, 'editorCodePlainText')"
            :rich-node-labels="richNodeLabels"
            :on-key-down="(event) => menusRef?.handleEditorKeyDown(event) ?? false"
            :on-pick-media-asset="(kind, onSelect) => openMediaPicker(kind, { onSelect })"
            @ready="(ed) => (editor = ed)"
            @change="(doc) => patchManuscript({ contentJson: doc })"
            @selection-change="
              selectionTick += 1;
              menusRef?.scheduleUpdate();
            "
            @focus-change="menusRef?.scheduleUpdate()"
            @media-files="(files, instance, pos) => void uploadAndInsertMedia(files, instance, pos)"
          />
          <template #fallback>
            <p :class="EDITOR_UI.meta">{{ t(locale, "loading") }}</p>
          </template>
        </ClientOnly>
      </div>
    </div>

    <EditorMenus
      ref="menusRef"
      :editor="editor"
      :locale="locale"
      :disabled="menusDisabled"
      :selection-tick="selectionTick"
      @pick-inline-image="(pos) => openMediaPicker('image', { position: pos })"
      @pick-inline-audio="(pos) => openMediaPicker('audio', { position: pos })"
      @pick-inline-video="(pos) => openMediaPicker('video', { position: pos })"
    />

    <MediaPickerModal
      :open="mediaPickerOpen"
      :locale="locale"
      :kind="mediaPickerKind"
      @close="
        mediaPickerOpen = false;
        mediaPickerForCover = false;
        mediaPickerCallback = null;
        mediaPickerPosition = undefined;
      "
      @select="handleMediaSelected"
      @session-expired="sessionExpired = true"
    />

    <MarkdownDrawer
      :open="markdownOpen"
      :locale="locale"
      :title="manuscript.title"
      :content-json="manuscript.contentJson"
      :disabled="reloading || actionBusy"
      @close="markdownOpen = false"
      @import="handleMarkdownImport"
    />

    <PostSettingsDialog
      ref="settingsRef"
      :open="settingsOpen"
      :locale="locale"
      :disabled="actionBusy"
      :reload-gen="reloadGen"
      :values="manuscript"
      :confirm-protection="reviewProtection"
      :category-tree="availableCategoryTree"
      :available-tags="availableTags"
      :slug-error="slugError"
      @close="settingsOpen = false"
      @change="patchManuscript"
      @tag-created="(tag) => (availableTags = [...availableTags, tag])"
      @confirm-protection="
        reviewProtection = false;
        settingsOpen = false;
      "
      @pick-cover-from-library="openMediaPicker('image', { forCover: true })"
    />

    <EditorDialog
      id="dialog-editor-publish"
      :open="publishOpen"
      :title="t(locale, 'editorPublishTiming')"
      :locale="locale"
      :dismissible="!actionBusy"
      @close="!actionBusy && (publishOpen = false)"
    >
      <div class="grid gap-4">
        <div class="grid gap-1.5 px-3.5 py-3 bg-inset border border-hairline rounded-[2px]">
          <strong>{{ manuscript.title.trim() || t(locale, "untitled") }}</strong>
          <span :class="EDITOR_UI.meta">
            /posts/{{ manuscript.slug.trim() || "auto" }}{{
              categoryName ? ` · ${categoryName}` : ""
            }}
          </span>
        </div>

        <fieldset
          class="border-0 m-0 p-0 min-w-0 flex flex-wrap gap-1"
          :aria-label="t(locale, 'editorPublishTiming')"
        >
          <button
            type="button"
            :class="EDITOR_UI.filter"
            :aria-pressed="publishTiming === 'now'"
            @click="
              publishTiming = 'now';
              scheduleError = null;
            "
          >
            {{ t(locale, "editorPublishNow") }}
          </button>
          <button
            type="button"
            :class="EDITOR_UI.filter"
            :aria-pressed="publishTiming === 'schedule'"
            @click="
              publishTiming = 'schedule';
              scheduleError = null;
            "
          >
            {{ t(locale, "editorPublishScheduled") }}
          </button>
        </fieldset>

        <div v-if="publishTiming === 'schedule'" :class="EDITOR_UI.field">
          <label :class="EDITOR_UI.fieldLabel" for="publish-schedule-input">{{
            t(locale, "editorMetaSchedule")
          }}</label>
          <input
            id="publish-schedule-input"
            v-model="scheduleDraft"
            type="datetime-local"
            :class="EDITOR_UI.input"
            :disabled="actionBusy"
            :aria-invalid="scheduleError ? 'true' : undefined"
            :aria-describedby="
              getFieldDescribedBy('publish-schedule-input', {
                hint: true,
                error: Boolean(scheduleError),
              })
            "
            @input="scheduleError = null"
          >
          <p id="publish-schedule-input-hint" :class="EDITOR_UI.meta">
            {{ tf(locale, "editorLocalTimezoneHint", { tz: localTimeZone }) }}
          </p>
          <p
            v-if="scheduleError"
            id="publish-schedule-input-error"
            :class="EDITOR_UI.feedbackError"
            data-tone="error"
            role="alert"
          >
            {{ scheduleError }}
          </p>
        </div>

        <div
          class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-3 border-t border-hairline"
        >
          <button
            type="button"
            :class="EDITOR_UI.button"
            :disabled="actionBusy"
            @click="publishOpen = false"
          >
            {{ t(locale, "cancel") }}
          </button>
          <button
            type="button"
            :class="EDITOR_UI.buttonPrimary"
            :disabled="actionBusy"
            @click="void handlePublish(publishTiming, scheduleDraft)"
          >
            <Send :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{
              publishTiming === "schedule"
                ? t(locale, "editorPublishScheduled")
                : isPublished && !isScheduled
                  ? t(locale, "editorActionUpdate")
                  : t(locale, "editorPublishNow")
            }}
          </button>
        </div>
      </div>
    </EditorDialog>

    <EditorConfirmDialog
      :open="replaceConfirmOpen"
      :locale="locale"
      :title="t(locale, 'editorConflictReplaceTitle')"
      :message="t(locale, 'editorConflictReplaceConfirm')"
      :confirm-label="t(locale, 'editorConflictReplaceServer')"
      destructive
      :busy="actionBusy"
      @close="replaceConfirmOpen = false"
      @confirm="
        replaceConfirmOpen = false;
        void performSave({ force: true });
      "
    />

    <PostPreviewModal
      :open="previewOpen"
      :locale="locale"
      :title="manuscript.title"
      :excerpt="manuscript.excerpt"
      :category-name="categoryName"
      :cover="manuscript.cover"
      :content-json="manuscript.contentJson"
      :live-slug="liveSlug"
      @close="previewOpen = false"
    />

    <EditorConfirmDialog
      :open="discardOpen"
      :locale="locale"
      :title="t(locale, 'editorActionDiscard')"
      :message="
        t(locale, isPublished ? 'editorDiscardConfirmPublished' : 'editorDiscardConfirmDraft')
      "
      destructive
      :busy="actionBusy"
      @close="discardOpen = false"
      @confirm="void handleConfirmDiscard()"
    />

    <EditorConfirmDialog
      :open="withdrawOpen"
      :locale="locale"
      :title="t(locale, isScheduled ? 'editorCancelSchedule' : 'editorActionWithdraw')"
      :message="
        isScheduled
          ? t(locale, 'adminArticleCancelScheduleConfirm')
          : tf(locale, 'adminArticleWithdrawConfirm', {
              title: manuscript.title.trim() || t(locale, 'untitled'),
            })
      "
      :busy="actionBusy"
      @close="withdrawOpen = false"
      @confirm="void handleConfirmWithdraw()"
    />

    <EditorConfirmDialog
      :open="deleteOpen"
      :locale="locale"
      :title="t(locale, 'editorActionDelete')"
      :message="
        tf(locale, 'editorDeleteConfirm', {
          title: manuscript.title.trim() || t(locale, 'untitled'),
        })
      "
      destructive
      :busy="actionBusy"
      @close="deleteOpen = false"
      @confirm="void handleConfirmDelete()"
    />

    <EditorConfirmDialog
      :open="leaveOpen"
      :locale="locale"
      :title="t(locale, 'editorStatusUnsaved')"
      :message="t(locale, 'editorLeaveConfirm')"
      destructive
      @close="leaveOpen = false"
      @confirm="handleConfirmLeave"
    />

    <div
      v-if="toastState"
      :class="EDITOR_UI.toast"
      :data-tone="toastState.tone"
      role="status"
      aria-live="polite"
    >
      {{ toastState.message }}
    </div>
  </div>
</template>
