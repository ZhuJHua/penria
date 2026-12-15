import {
  countDocWords,
  type Editor,
  EMPTY_PENRIA_DOC,
  normalizePenriaDoc,
  PenriaEditor,
} from "@penria/editor/react";
import type { TiptapDoc } from "@penria/schema";
import {
  ArrowLeft,
  Bold,
  CalendarX2,
  CheckSquare,
  Code,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  Heading2,
  Heading3,
  ImagePlus,
  Info,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Strikethrough,
  Table,
  Trash2,
  Undo2,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AdminApiError,
  type AdminPostDetail,
  adminApi,
  type CategoryRecord,
  type CategoryTreeNode,
  extractIdempotencyConflict,
  type MediaSummary,
  type TagRecord,
} from "@/components/admin/api";
import {
  ALLOWED_AUDIO_MIME,
  ALLOWED_IMAGE_MIME,
  ALLOWED_VIDEO_MIME,
  AUDIO_ACCEPT,
  copyToClipboard,
  createIdempotencyKey,
  fromDatetimeLocal,
  getRichNodeLabels,
  IMAGE_ACCEPT,
  isScheduledTime,
  isValidSlug,
  toDatetimeLocal,
  VIDEO_ACCEPT,
} from "@/components/admin/format";
import { SessionExpiredNotice } from "@/components/admin/session-notice";
import {
  ActionMenu,
  type ActionMenuEntry,
  Button,
  ConfirmDialog,
  Dialog,
  FeedbackNote,
  Field,
  getFieldDescribedBy,
  Icon,
  SegmentedControl,
  SemanticStamp,
  useSite,
} from "@/components/ui";
import { t, tf } from "@/i18n";
import type { FeedbackTone } from "@/lib/preferences";
import { EditorFloatingMenus, type EditorMenusHandle } from "./editor-menus";
import { draftProtection, protectionChanged } from "./post-protection";
import { PostSettingsDialog, type PostSettingsValues } from "./post-settings-dialog";
import { PreviewDialog } from "./preview-dialog";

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

interface PostEditorWorkspaceProps {
  initialPost: AdminPostDetail | null;
  categories: CategoryRecord[];
  categoryTree: CategoryTreeNode[];
  tags: TagRecord[];
  initialPreview?: boolean;
}

export function PostEditorWorkspace({
  initialPost,
  categories,
  categoryTree,
  tags: initialTags,
  initialPreview = false,
}: PostEditorWorkspaceProps) {
  const { locale, toast } = useSite();

  const [postMeta, setPostMeta] = useState<AdminPostDetail | null>(initialPost);
  const [manuscript, setManuscript] = useState<ManuscriptState>(() =>
    extractManuscript(initialPost),
  );
  const [availableCategories, setAvailableCategories] = useState<CategoryRecord[]>(categories);
  const [availableCategoryTree, setAvailableCategoryTree] =
    useState<CategoryTreeNode[]>(categoryTree);
  const [availableTags, setAvailableTags] = useState<TagRecord[]>(initialTags);
  const [editorKey, setEditorKey] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [, setSelectionTick] = useState(0);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(initialPreview);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishTiming, setPublishTiming] = useState<"now" | "schedule">("now");
  const [scheduleDraft, setScheduleDraft] = useState("");
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [replaceConfirmOpen, setReplaceConfirmOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);

  const [savePhase, setSavePhase] = useState<SavePhase>(initialPost ? "saved" : "idle");
  const [dirty, setDirty] = useState(false);
  const [conflict, setConflict] = useState(Boolean(initialPost?.draftConflict));
  const [sessionExpired, setSessionExpired] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadGen, setReloadGen] = useState(0);
  const [slugError, setSlugError] = useState<string | null>(null);

  const titleRef = useRef<HTMLTextAreaElement>(null);
  const slugInputRef = useRef<HTMLInputElement>(null);
  const inlineImageRef = useRef<HTMLInputElement>(null);
  const inlineImagePosRef = useRef<number | null>(null);
  const mediaPickKindRef = useRef<"image" | "audio" | "video">("image");
  const mediaPickCallbackRef = useRef<
    ((asset: { url: string; id: string; originalName: string }) => void) | null
  >(null);
  const menusRef = useRef<EditorMenusHandle | null>(null);
  const richNodeLabels = useMemo(() => getRichNodeLabels(locale), [locale]);

  const [reviewProtection, setReviewProtection] = useState(false);
  const protectionSeq = useRef(0);
  const pendingPassword = useRef<string | null | undefined>(undefined);
  const manuscriptRef = useRef(manuscript);
  manuscriptRef.current = manuscript;
  const postMetaRef = useRef(postMeta);
  postMetaRef.current = postMeta;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const conflictRef = useRef(conflict);
  conflictRef.current = conflict;

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightSaveRef = useRef<Promise<AdminPostDetail | null> | null>(null);
  const actionInFlightRef = useRef(false);
  const queuedAgainRef = useRef(false);
  const suppressRequeueRef = useRef(false);
  const editSeqRef = useRef(0);
  const allowLeaveRef = useRef(false);
  const createKeyRef = useRef<string>(createIdempotencyKey());

  const shouldBlockNavigation = useCallback(
    () =>
      !allowLeaveRef.current &&
      (dirtyRef.current ||
        conflictRef.current ||
        inFlightSaveRef.current !== null ||
        actionInFlightRef.current),
    [],
  );

  const leaveTarget = useRef("/admin");
  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) {
      if (shouldBlockNavigation()) event.preventDefault();
    }
    function guardClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        !shouldBlockNavigation()
      )
        return;
      const link =
        event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (
        !link ||
        link.target === "_blank" ||
        link.hasAttribute("download") ||
        link.getAttribute("href")?.startsWith("#") ||
        link.isContentEditable
      )
        return;
      event.preventDefault();
      leaveTarget.current = link.href;
      setLeaveOpen(true);
    }
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", guardClick);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", guardClick);
    };
  }, [shouldBlockNavigation]);

  const cancelPendingSave = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    queuedAgainRef.current = false;
    suppressRequeueRef.current = true;
  }, []);

  const settleInFlightSave = useCallback(async () => {
    cancelPendingSave();
    if (inFlightSaveRef.current) {
      await inFlightSaveRef.current;
    }
  }, [cancelPendingSave]);

  const stats = useMemo(() => countDocWords(manuscript.contentJson), [manuscript.contentJson]);

  const resizeTitle = useCallback(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  useLayoutEffect(() => {
    resizeTitle();
  }, [manuscript.title, resizeTitle]);

  useEffect(() => {
    document.fonts?.ready.then(resizeTitle);
    const onResize = () => {
      resizeTitle();
      menusRef.current?.scheduleUpdate();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [resizeTitle]);

  const handleStaleTags = useCallback(async () => {
    setSettingsOpen(true);
    try {
      const fresh = await adminApi.getTaxonomy();
      setAvailableCategories(fresh.categories);
      setAvailableCategoryTree(fresh.categoryTree);
      setAvailableTags(fresh.tags);
      const validTagIds = new Set(fresh.tags.map((item) => item.id));
      const validCatIds = new Set(fresh.categories.map((item) => item.id));
      setManuscript((prev) => {
        const next: ManuscriptState = {
          ...prev,
          tags: prev.tags.filter((item) => validTagIds.has(item.id)),
          categoryId: prev.categoryId && validCatIds.has(prev.categoryId) ? prev.categoryId : null,
        };
        manuscriptRef.current = next;
        return next;
      });
    } catch {
      // Keep current manuscript if refresh fails.
    }
    toast(t(locale, "errorGeneric"), "warning");
  }, [locale, toast]);

  const showConflict = useCallback(() => {
    setConflict(true);
    conflictRef.current = true;
    setSavePhase("error");
  }, []);

  const syncProtection = useCallback((post: AdminPostDetail, submitted: number) => {
    if (protectionSeq.current !== submitted) return;
    pendingPassword.current = undefined;
    const next = draftProtection(post);
    manuscriptRef.current = { ...manuscriptRef.current, ...next };
    setManuscript((previous) => ({ ...previous, ...next }));
  }, []);
  const reviewServerProtection = useCallback(
    (post: AdminPostDetail) => {
      postMetaRef.current = post;
      setPostMeta(post);
      syncProtection(post, protectionSeq.current);
      showConflict();
      setReviewProtection(true);
      setPublishOpen(false);
      setSettingsOpen(true);
    },
    [showConflict, syncProtection],
  );

  const performSave = useCallback(
    (
      options: { force?: boolean; allowDuringAction?: boolean } = {},
    ): Promise<AdminPostDetail | null> => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (reviewProtection || (conflictRef.current && !options.force)) return Promise.resolve(null);
      if (actionInFlightRef.current && !options.allowDuringAction) {
        if (!suppressRequeueRef.current) queuedAgainRef.current = true;
        return Promise.resolve(null);
      }
      if (inFlightSaveRef.current) {
        suppressRequeueRef.current = false;
        queuedAgainRef.current = true;
        return inFlightSaveRef.current;
      }

      suppressRequeueRef.current = false;
      const run = (async (): Promise<AdminPostDetail | null> => {
        setSavePhase("saving");

        let latestResult: AdminPostDetail | null = null;
        try {
          do {
            queuedAgainRef.current = false;
            const submittedSeq = editSeqRef.current;
            const draft = manuscriptRef.current;
            const submittedProtection = protectionSeq.current;
            const accessPassword = pendingPassword.current;
            const current = postMetaRef.current;
            const trimmedSlug = draft.slug.trim().toLowerCase();
            const validSlugValue =
              trimmedSlug && isValidSlug(trimmedSlug) ? trimmedSlug : undefined;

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
                  createKeyRef.current,
                );
                postMetaRef.current = post;
                setPostMeta(post);
                if (!trimmedSlug && post.slug) {
                  setManuscript((prev) => {
                    if (prev.slug) return prev;
                    const next = { ...prev, slug: post.slug };
                    manuscriptRef.current = next;
                    return next;
                  });
                }
                const modifiedElsewhere =
                  (initialVersion !== undefined && post.version !== initialVersion) ||
                  (initialDraftVersion !== undefined && post.draftVersion !== initialDraftVersion);
                if (modifiedElsewhere) {
                  const saved = draftProtection(post);
                  if (
                    saved.visibility !== draft.visibility ||
                    saved.passwordProtected !== draft.passwordProtected
                  )
                    reviewServerProtection(post);
                  else showConflict();
                  return null;
                }
                latestResult = post;
              } catch (createError) {
                const mismatch = extractIdempotencyConflict(createError);
                if (!mismatch) throw createError;
                const { post: existing, initialVersion, initialDraftVersion } = mismatch;
                postMetaRef.current = existing;
                setPostMeta(existing);
                setDirty(true);
                dirtyRef.current = true;
                if (!trimmedSlug && existing.slug) {
                  setManuscript((prev) => {
                    if (prev.slug) return prev;
                    const next = { ...prev, slug: existing.slug };
                    manuscriptRef.current = next;
                    return next;
                  });
                }
                const unmodifiedSinceCreate =
                  existing.version === initialVersion &&
                  existing.draftVersion === initialDraftVersion;
                if (!unmodifiedSinceCreate) {
                  const saved = draftProtection(existing);
                  if (
                    saved.visibility !== draft.visibility ||
                    saved.passwordProtected !== draft.passwordProtected
                  )
                    reviewServerProtection(existing);
                  else showConflict();
                  return null;
                }
                setConflict(false);
                conflictRef.current = false;
                if (!suppressRequeueRef.current) {
                  setSavePhase("saving");
                  queuedAgainRef.current = true;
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
              postMetaRef.current = post;
              setPostMeta(post);
              latestResult = post;
            }

            syncProtection(latestResult, submittedProtection);
            setConflict(false);
            conflictRef.current = false;
            setSessionExpired(false);
            if (!trimmedSlug || validSlugValue) setSlugError(null);
            if (editSeqRef.current === submittedSeq) {
              setDirty(false);
              dirtyRef.current = false;
              setSavePhase("saved");
            } else if (!suppressRequeueRef.current) {
              setSavePhase("saving");
              queuedAgainRef.current = true;
            }
          } while (queuedAgainRef.current);

          return latestResult;
        } catch (error) {
          if (error instanceof AdminApiError) {
            if (error.status === 401) {
              setSessionExpired(true);
              setSavePhase("error");
              return null;
            }
            if (error.code === "draft_conflict" || error.code === "version_conflict") {
              showConflict();
              return null;
            }
            if (error.code === "stale_tags") {
              setSavePhase("error");
              void handleStaleTags();
              return null;
            }
            if (error.code === "stale_media") {
              setSavePhase("error");
              toast(error.message, "error");
              return null;
            }
            if (error.code === "invalid_slug") {
              setSettingsOpen(true);
              setSlugError(t(locale, "editorMetaSlugHint"));
              setSavePhase("error");
              return null;
            }
            if (error.code === "slug_conflict") {
              setSettingsOpen(true);
              setSlugError(t(locale, "slugTaken"));
              setSavePhase("error");
              return null;
            }
          }
          setSavePhase("error");
          return null;
        } finally {
          inFlightSaveRef.current = null;
        }
      })();

      inFlightSaveRef.current = run;
      return run;
    },
    [
      handleStaleTags,
      locale,
      showConflict,
      toast,
      reviewProtection,
      syncProtection,
      reviewServerProtection,
    ],
  );

  const queueSave = useCallback(() => {
    setDirty(true);
    dirtyRef.current = true;
    suppressRequeueRef.current = false;
    if (conflictRef.current) return;
    setSavePhase("unsaved");
    if (actionInFlightRef.current) {
      queuedAgainRef.current = true;
      return;
    }
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void performSave();
    }, 550);
  }, [performSave]);

  const finishAction = useCallback(() => {
    actionInFlightRef.current = false;
    setActionBusy(false);
    if (
      queuedAgainRef.current &&
      dirtyRef.current &&
      !conflictRef.current &&
      !allowLeaveRef.current
    ) {
      queuedAgainRef.current = false;
      queueSave();
    }
  }, [queueSave]);

  const patchManuscript = useCallback(
    ({
      accessPassword,
      ...patch
    }: Partial<ManuscriptState> & { accessPassword?: string | null }) => {
      if (accessPassword !== undefined || patch.visibility !== undefined) protectionSeq.current++;
      if (accessPassword !== undefined) pendingPassword.current = accessPassword;
      editSeqRef.current += 1;
      setManuscript((prev) => {
        const next = { ...prev, ...patch };
        manuscriptRef.current = next;
        return next;
      });
      if ("slug" in patch) {
        const nextSlug = (patch.slug ?? "").trim().toLowerCase();
        setSlugError(nextSlug && !isValidSlug(nextSlug) ? t(locale, "editorMetaSlugHint") : null);
      }
      queueSave();
    },
    [locale, queueSave],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void performSave();
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden && saveTimerRef.current) {
        void performSave();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [performSave]);

  const uploadAndInsertMedia = useCallback(
    async (files: File[], instance: Editor, position?: number) => {
      const valid = files.filter(
        (file) =>
          ALLOWED_IMAGE_MIME.has(file.type) ||
          ALLOWED_AUDIO_MIME.has(file.type) ||
          ALLOWED_VIDEO_MIME.has(file.type),
      );
      if (valid.length === 0) {
        toast(t(locale, "errorGeneric"), "error");
        return;
      }
      let targetPos = position ?? instance.state.selection.from;
      let uploadedCount = 0;
      for (const file of valid) {
        try {
          const media = await adminApi.uploadMedia(file);
          const safePos = Math.min(Math.max(1, targetPos), instance.state.doc.content.size);
          if (ALLOWED_AUDIO_MIME.has(file.type)) {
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
          } else if (ALLOWED_VIDEO_MIME.has(file.type)) {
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
          targetPos = instance.state.selection.from;
          uploadedCount++;
        } catch (error) {
          if (error instanceof AdminApiError && error.status === 401) {
            setSessionExpired(true);
            return;
          }
          toast(t(locale, "errorGeneric"), "error");
        }
      }
      if (uploadedCount > 0) toast(t(locale, "adminMediaUploaded"), "success");
    },
    [locale, toast],
  );

  const openMediaPicker = useCallback(
    (
      kind: "image" | "audio" | "video",
      opts: {
        position?: number;
        onSelect?: (asset: { url: string; id: string; originalName: string }) => void;
      },
    ) => {
      const input = inlineImageRef.current;
      if (!input) return;
      mediaPickKindRef.current = kind;
      inlineImagePosRef.current = opts.position ?? null;
      mediaPickCallbackRef.current = opts.onSelect ?? null;
      input.accept =
        kind === "audio" ? AUDIO_ACCEPT : kind === "video" ? VIDEO_ACCEPT : IMAGE_ACCEPT;
      input.click();
    },
    [],
  );

  function handleConfirmLeave() {
    allowLeaveRef.current = true;
    cancelPendingSave();
    dirtyRef.current = false;
    conflictRef.current = false;
    setDirty(false);
    setLeaveOpen(false);
    window.location.assign(leaveTarget.current);
  }

  function loadManuscript(post: AdminPostDetail) {
    setReviewProtection(false);
    postMetaRef.current = post;
    setPostMeta(post);
    pendingPassword.current = undefined;
    const next = extractManuscript(post);
    manuscriptRef.current = next;
    setManuscript(next);
    setEditorKey((k) => k + 1);
    setConflict(Boolean(post.draftConflict));
    conflictRef.current = Boolean(post.draftConflict);
    setSessionExpired(false);
    setSlugError(null);
    setDirty(false);
    dirtyRef.current = false;
    setSavePhase("saved");
  }

  async function handleReloadLatest() {
    if (actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    setActionBusy(true);
    setReloading(true);
    setReloadGen((g) => g + 1);
    try {
      const reloadSeq = editSeqRef.current;
      await settleInFlightSave();
      const current = postMetaRef.current;
      if (!current) return;
      const { post } = await adminApi.getPost(current.id);
      if (editSeqRef.current !== reloadSeq) {
        showConflict();
        return;
      }
      loadManuscript(post);
      toast(t(locale, "saved"), "success");
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        setSessionExpired(true);
      } else {
        toast(t(locale, "errorGeneric"), "error");
      }
    } finally {
      setReloading(false);
      finishAction();
    }
  }

  function openPublishDialog() {
    if (actionInFlightRef.current || conflictRef.current) return;
    if (!manuscriptRef.current.title.trim()) {
      titleRef.current?.focus();
      toast(t(locale, "editorNeedTitleBody"), "error");
      return;
    }
    const trimmedSlug = manuscriptRef.current.slug.trim().toLowerCase();
    if (trimmedSlug && !isValidSlug(trimmedSlug)) {
      setSettingsOpen(true);
      setSlugError(t(locale, "editorMetaSlugHint"));
      requestAnimationFrame(() => slugInputRef.current?.focus());
      return;
    }
    const hasFuture = isScheduledTime(manuscriptRef.current.publishAt);
    setPublishTiming(hasFuture ? "schedule" : "now");
    setScheduleDraft(manuscriptRef.current.publishAt);
    setScheduleError(null);
    setPublishOpen(true);
  }

  async function handlePublish(mode: "now" | "schedule", publishAtLocal: string) {
    if (actionInFlightRef.current || conflictRef.current) return;
    const pastScheduleMsg = t(locale, "scheduleTimePast");
    if (mode === "schedule" && !isScheduledTime(publishAtLocal)) {
      setScheduleError(
        publishAtLocal.trim() ? pastScheduleMsg : t(locale, "editorMetaScheduleHint"),
      );
      requestAnimationFrame(() => document.getElementById("publish-schedule-input")?.focus());
      return;
    }

    setScheduleError(null);
    actionInFlightRef.current = true;
    setActionBusy(true);
    try {
      await settleInFlightSave();
      if (conflictRef.current) return;
      let current = postMetaRef.current;
      if (!current) {
        current = await performSave({ allowDuringAction: true });
        if (!current || conflictRef.current) return;
      }
      // Re-validate after awaiting pending autosave so an elapsed schedule never publishes live immediately.
      if (mode === "schedule" && !isScheduledTime(publishAtLocal)) {
        setScheduleError(pastScheduleMsg);
        requestAnimationFrame(() => document.getElementById("publish-schedule-input")?.focus());
        return;
      }
      const submittedSeq = editSeqRef.current;
      const draft = manuscriptRef.current;
      const submittedProtection = protectionSeq.current;
      const accessPassword = pendingPassword.current;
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
      postMetaRef.current = post;
      setPostMeta(post);
      setConflict(false);
      conflictRef.current = false;
      setSessionExpired(false);
      setSlugError(null);
      setPublishOpen(false);
      toast(
        t(
          locale,
          post.effectiveStatus === "scheduled" ? "editorScheduleSuccess" : "editorPublishSuccess",
        ),
        post.effectiveStatus === "scheduled" ? "info" : "success",
      );
      if (editSeqRef.current === submittedSeq) {
        const synced = extractManuscript(post);
        manuscriptRef.current = synced;
        setManuscript(synced);
        setDirty(false);
        dirtyRef.current = false;
        setSavePhase("saved");
        if (!initialPost) {
          allowLeaveRef.current = true;
          window.location.replace(`/admin/posts/${encodeURIComponent(post.id)}`);
        }
      } else {
        queuedAgainRef.current = true;
      }
    } catch (error) {
      if (error instanceof AdminApiError) {
        if (error.status === 401) {
          setPublishOpen(false);
          setSessionExpired(true);
          return;
        }
        if (error.code === "schedule_time_past") {
          setScheduleError(pastScheduleMsg);
          requestAnimationFrame(() => document.getElementById("publish-schedule-input")?.focus());
          return;
        }
        if (error.code === "slug_conflict") {
          setPublishOpen(false);
          setSettingsOpen(true);
          setSlugError(t(locale, "slugTaken"));
          requestAnimationFrame(() => slugInputRef.current?.focus());
          return;
        }
        if (error.code === "invalid_slug") {
          setPublishOpen(false);
          setSettingsOpen(true);
          setSlugError(t(locale, "editorMetaSlugHint"));
          requestAnimationFrame(() => slugInputRef.current?.focus());
          return;
        }
        if (error.code === "stale_tags") {
          await handleStaleTags();
          return;
        }
        if (error.code === "version_conflict" || error.code === "draft_conflict") {
          setPublishOpen(false);
          setConflict(true);
          conflictRef.current = true;
          toast(t(locale, "editorConflict"), "error");
          return;
        }
        toast(error.message, "error");
      } else {
        toast(t(locale, "errorGeneric"), "error");
      }
    } finally {
      finishAction();
    }
  }

  async function handleConfirmWithdraw() {
    if (actionInFlightRef.current || conflictRef.current) return;
    actionInFlightRef.current = true;
    setActionBusy(true);
    setReloading(true);
    try {
      await settleInFlightSave();
      if (conflictRef.current) return;
      const current = dirtyRef.current
        ? await performSave({ allowDuringAction: true })
        : postMetaRef.current;
      if (!current || conflictRef.current) return;
      const submittedSeq = editSeqRef.current;
      const { post } = await adminApi.withdrawPost(current.id, {
        expectedVersion: current.version,
        expectedDraftVersion: current.draftVersion,
      });
      if (submittedSeq !== editSeqRef.current) {
        showConflict();
        return;
      }
      setReloadGen((g) => g + 1);
      loadManuscript(post);
      toast(t(locale, "editorWithdrawSuccess"), "info");
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        setSessionExpired(true);
      } else if (error instanceof AdminApiError && error.status === 409) {
        showConflict();
      } else {
        toast(t(locale, "errorGeneric"), "error");
      }
    } finally {
      setWithdrawOpen(false);
      setReloading(false);
      finishAction();
    }
  }

  async function handleConfirmDiscard() {
    if (actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    setActionBusy(true);
    setReloadGen((g) => g + 1);
    try {
      await settleInFlightSave();
      const current = postMetaRef.current;
      if (!current) {
        pendingPassword.current = undefined;
        const blank = extractManuscript(null);
        manuscriptRef.current = blank;
        setManuscript(blank);
        setEditorKey((k) => k + 1);
        setDirty(false);
        dirtyRef.current = false;
        setDiscardOpen(false);
        return;
      }

      const result = await adminApi.discardPostDraft(current.id, {
        expectedStatus: current.status === "published" ? "published" : "draft",
        expectedVersion: current.version,
        expectedDraftVersion: current.draftVersion,
      });

      if (result.deleted) {
        setDirty(false);
        dirtyRef.current = false;
        setConflict(false);
        conflictRef.current = false;
        setDiscardOpen(false);
        allowLeaveRef.current = true;
        window.location.assign("/admin");
        return;
      }

      loadManuscript(result.post);
      setDiscardOpen(false);
      toast(t(locale, "saved"), "success");
    } catch (error) {
      setDiscardOpen(false);
      if (error instanceof AdminApiError && error.status === 401) {
        setSessionExpired(true);
      } else if (error instanceof AdminApiError && error.status === 409) {
        showConflict();
        toast(t(locale, "editorConflict"), "error");
      } else {
        toast(t(locale, "errorGeneric"), "error");
      }
    } finally {
      finishAction();
    }
  }

  async function handleConfirmDelete() {
    const current = postMetaRef.current;
    if (!current || actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    setActionBusy(true);
    try {
      await settleInFlightSave();
      await adminApi.deletePost(current.id);
      setDeleteOpen(false);
      setDirty(false);
      dirtyRef.current = false;
      setConflict(false);
      conflictRef.current = false;
      allowLeaveRef.current = true;
      window.location.assign("/admin");
    } catch (error) {
      setDeleteOpen(false);
      if (error instanceof AdminApiError && error.status === 401) {
        setSessionExpired(true);
      } else {
        toast(t(locale, "errorGeneric"), "error");
      }
    } finally {
      finishAction();
    }
  }

  async function handleCopyLocalDraft() {
    const bodyText = editor?.getText() ?? "";
    const combined = `${manuscript.title.trim()}\n\n${bodyText}`.trim();
    const ok = await copyToClipboard(combined);
    toast(
      ok ? t(locale, "editorConflictCopied") : t(locale, "copyFailed"),
      ok ? "success" : "warning",
    );
  }

  const isPublished = postMeta?.status === "published";
  const isScheduled = postMeta?.effectiveStatus === "scheduled";
  const hasUnpublished = Boolean(isPublished && (postMeta?.hasUnpublishedChanges || dirty));
  const canDiscard = isPublished ? hasUnpublished : Boolean(postMeta || dirty);
  const categoryName =
    availableCategories.find((cat) => cat.id === manuscript.categoryId)?.name ?? null;
  const liveSlug = isPublished && !isScheduled && postMeta?.slug ? postMeta.slug : null;

  const statusText = isScheduled
    ? t(locale, "adminStatusScheduled")
    : !isPublished
      ? t(locale, "adminStatusDraft")
      : hasUnpublished
        ? t(locale, "adminStatusDirty")
        : t(locale, "adminStatusPublished");

  const statusTone: FeedbackTone | undefined = conflict
    ? "error"
    : isScheduled
      ? "info"
      : isPublished
        ? hasUnpublished
          ? "warning"
          : "success"
        : undefined;

  const saveTone: FeedbackTone | undefined =
    savePhase === "saved"
      ? "success"
      : savePhase === "saving"
        ? "info"
        : savePhase === "error"
          ? "error"
          : savePhase === "unsaved"
            ? "warning"
            : undefined;

  const saveLabel =
    savePhase === "saving"
      ? t(locale, "editorStatusSaving")
      : savePhase === "saved"
        ? t(locale, "editorStatusSaved")
        : savePhase === "error"
          ? t(locale, "editorStatusError")
          : savePhase === "unsaved"
            ? t(locale, "editorStatusUnsaved")
            : "";

  const publishLabel = isScheduled
    ? t(locale, "editorActionSchedule")
    : isPublished
      ? t(locale, "editorActionUpdate")
      : t(locale, "editorActionPublish");

  const localTimeZone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Local",
    [],
  );

  const moreMenuItems: ActionMenuEntry[] = [
    ...(liveSlug
      ? [
          {
            id: "view-published",
            label: t(locale, "editorViewPublished"),
            icon: ExternalLink,
            href: `/posts/${encodeURIComponent(liveSlug)}`,
            target: "_blank",
            rel: "noopener noreferrer",
          },
        ]
      : []),
    ...(isScheduled
      ? [
          {
            id: "cancel-schedule",
            label: t(locale, "editorCancelSchedule"),
            icon: CalendarX2,
            disabled: actionBusy || conflict,
            onSelect: () => setWithdrawOpen(true),
          },
        ]
      : isPublished
        ? [
            {
              id: "withdraw",
              label: t(locale, "editorActionWithdraw"),
              icon: Undo2,
              disabled: actionBusy || conflict,
              onSelect: () => setWithdrawOpen(true),
            },
          ]
        : []),
    ...(canDiscard
      ? [
          {
            id: "discard",
            label: t(locale, "editorActionDiscard"),
            icon: RotateCcw,
            disabled: actionBusy,
            onSelect: () => setDiscardOpen(true),
          },
        ]
      : []),
    ...(postMeta
      ? [
          {
            id: "sep-delete",
            type: "separator" as const,
            hidden: !liveSlug && !isPublished && !canDiscard,
          },
          {
            id: "delete",
            label: t(locale, "editorActionDelete"),
            icon: Trash2,
            tone: "error" as const,
            disabled: actionBusy,
            onSelect: () => setDeleteOpen(true),
          },
        ]
      : []),
  ];

  const toolbarItems = [
    {
      id: "bold",
      label: t(locale, "editorToolBold"),
      icon: Bold,
      active: Boolean(editor?.isActive("bold")),
      run: () => editor?.chain().focus().toggleBold().run(),
    },
    {
      id: "italic",
      label: t(locale, "editorToolItalic"),
      icon: Italic,
      active: Boolean(editor?.isActive("italic")),
      run: () => editor?.chain().focus().toggleItalic().run(),
    },
    {
      id: "strike",
      label: t(locale, "editorToolStrike"),
      icon: Strikethrough,
      active: Boolean(editor?.isActive("strike")),
      run: () => editor?.chain().focus().toggleStrike().run(),
    },
    {
      id: "code",
      label: t(locale, "editorToolCode"),
      icon: Code,
      active: Boolean(editor?.isActive("code")),
      run: () => editor?.chain().focus().toggleCode().run(),
    },
    {
      id: "link",
      label: t(locale, "editorToolLink"),
      icon: Link2,
      active: Boolean(editor?.isActive("link")),
      run: () => menusRef.current?.openLinkDialog(),
    },
    {
      id: "h2",
      label: t(locale, "editorToolH2"),
      icon: Heading2,
      active: Boolean(editor?.isActive("heading", { level: 2 })),
      run: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      id: "h3",
      label: t(locale, "editorToolH3"),
      icon: Heading3,
      active: Boolean(editor?.isActive("heading", { level: 3 })),
      run: () => editor?.chain().focus().toggleHeading({ level: 3 }).run(),
    },
    {
      id: "quote",
      label: t(locale, "editorToolQuote"),
      icon: Quote,
      active: Boolean(editor?.isActive("blockquote")),
      run: () => editor?.chain().focus().toggleBlockquote().run(),
    },
    {
      id: "bullet",
      label: t(locale, "editorToolBulletList"),
      icon: List,
      active: Boolean(editor?.isActive("bulletList")),
      run: () => editor?.chain().focus().toggleBulletList().run(),
    },
    {
      id: "ordered",
      label: t(locale, "editorToolOrderedList"),
      icon: ListOrdered,
      active: Boolean(editor?.isActive("orderedList")),
      run: () => editor?.chain().focus().toggleOrderedList().run(),
    },
    {
      id: "task",
      label: t(locale, "editorToolTaskList"),
      icon: CheckSquare,
      active: Boolean(editor?.isActive("taskList")),
      run: () => editor?.chain().focus().toggleTaskList().run(),
    },
    {
      id: "codeBlock",
      label: t(locale, "editorToolCodeBlock"),
      icon: Code2,
      active: Boolean(editor?.isActive("codeBlock")),
      run: () => editor?.chain().focus().toggleCodeBlock().run(),
    },
    {
      id: "callout",
      label: t(locale, "editorToolCallout"),
      icon: Info,
      active: Boolean(editor?.isActive("callout")),
      run: () => editor?.chain().focus().setCallout("info").run(),
    },
    {
      id: "image",
      label: t(locale, "editorToolImage"),
      icon: ImagePlus,
      active: false,
      run: () => {
        if (!editor) return;
        openMediaPicker("image", { position: editor.state.selection.from });
      },
    },
    {
      id: "table",
      label: t(locale, "editorToolTable"),
      icon: Table,
      active: Boolean(editor?.isActive("table")),
      run: () =>
        editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    {
      id: "hr",
      label: t(locale, "editorToolDivider"),
      icon: Minus,
      active: false,
      run: () => editor?.chain().focus().setHorizontalRule().run(),
    },
  ];

  return (
    <>
      <div className="desk editorbar">
        <h1 className="sr-only">{t(locale, "editorPageTitle")}</h1>

        <div className="editor-top">
          <div className="od-cluster">
            <a href="/admin" className="quiet">
              <Icon icon={ArrowLeft} size={15} />
              {t(locale, "navArticles")}
            </a>
            <SemanticStamp tone={statusTone}>{statusText}</SemanticStamp>
            {saveLabel ? (
              <span className="meta" data-tone={saveTone} role="status">
                {saveLabel}
              </span>
            ) : null}
          </div>

          <div className="od-cluster editor-actions">
            <Button onClick={() => setSettingsOpen(true)}>
              <Icon icon={SlidersHorizontal} size={15} />
              {t(locale, "editorActionSettings")}
            </Button>
            <Button onClick={() => setPreviewOpen(true)}>
              <Icon icon={Eye} size={15} />
              {t(locale, "editorActionPreview")}
            </Button>
            <Button
              variant="primary"
              disabled={Boolean(conflict) || actionBusy}
              onClick={openPublishDialog}
            >
              <Icon icon={Send} size={15} />
              {publishLabel}
            </Button>
            {moreMenuItems.length > 0 ? (
              <ActionMenu
                label={t(locale, "moreActions")}
                disabled={actionBusy}
                items={moreMenuItems}
              />
            ) : null}
          </div>
        </div>

        <div
          className="od-cluster editor-tools"
          role="toolbar"
          aria-label={t(locale, "editorPageTitle")}
        >
          {toolbarItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className="button"
              aria-label={item.label}
              title={item.label}
              aria-pressed={item.active}
              disabled={!editor || reloading}
              onMouseDown={(e) => e.preventDefault()}
              onClick={item.run}
            >
              <Icon icon={item.icon} size={15} />
            </button>
          ))}
        </div>
      </div>

      <div className="prose-column editor-area">
        {sessionExpired ? (
          <div style={{ marginBlockEnd: 20 }}>
            <SessionExpiredNotice newTab />
          </div>
        ) : null}

        {conflict ? (
          <div className="surface-inset form-stack" style={{ marginBlockEnd: 20 }}>
            <FeedbackNote tone="error" role="alert">
              {t(locale, reviewProtection ? "protectionConflict" : "editorConflict")}
            </FeedbackNote>
            <div className="od-cluster">
              <Button disabled={actionBusy} onClick={() => void handleReloadLatest()}>
                {t(locale, "editorConflictLoadServer")}
              </Button>
              <Button disabled={actionBusy} onClick={() => void handleCopyLocalDraft()}>
                <Icon icon={Copy} size={14} />
                {t(locale, "editorConflictCopyMine")}
              </Button>
              <Button
                tone="error"
                disabled={actionBusy}
                onClick={() =>
                  reviewProtection ? setSettingsOpen(true) : setReplaceConfirmOpen(true)
                }
              >
                {t(locale, reviewProtection ? "confirmProtection" : "editorConflictReplaceServer")}
              </Button>
            </div>
          </div>
        ) : null}

        <label className="sr-only" htmlFor="editor-title">
          {t(locale, "editorTitlePlaceholder")}
        </label>
        <textarea
          ref={titleRef}
          id="editor-title"
          className="article-title editor-title"
          rows={1}
          maxLength={200}
          disabled={reloading}
          placeholder={t(locale, "editorTitlePlaceholder")}
          value={manuscript.title}
          onChange={(e) => patchManuscript({ title: e.currentTarget.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              editor?.commands.focus("start");
            }
          }}
        />

        <p className="meta input-hint">
          {stats.wordCount > 0
            ? `${stats.wordCount} · ${tf(locale, "readingMinutes", { minutes: stats.readingTimeMinutes })}`
            : t(locale, "editorBodyPlaceholder")}
        </p>

        <div className="editor-body">
          <PenriaEditor
            key={editorKey}
            content={manuscript.contentJson}
            editable={!reloading}
            placeholder={t(locale, "editorBodyPlaceholder")}
            ariaLabel={t(locale, "editorPageTitle")}
            codeBlockLabel={t(locale, "editorToolCodeBlock")}
            codeLanguageLabel={t(locale, "editorCodeLanguage")}
            plainTextLabel={t(locale, "editorCodePlainText")}
            richNodeLabels={richNodeLabels}
            onEditorReady={setEditor}
            onChange={(doc) => patchManuscript({ contentJson: doc })}
            onSelectionChange={() => {
              setSelectionTick((n) => n + 1);
              menusRef.current?.scheduleUpdate();
            }}
            onFocusChange={() => menusRef.current?.scheduleUpdate()}
            onKeyDown={(event) => menusRef.current?.handleEditorKeyDown(event) ?? false}
            onMediaFiles={(files, instance, pos) => {
              void uploadAndInsertMedia(files, instance, pos);
            }}
            onPickMediaAsset={(kind, onSelect) => {
              openMediaPicker(kind, { onSelect });
            }}
          />
        </div>
      </div>

      <input
        ref={inlineImageRef}
        type="file"
        accept={IMAGE_ACCEPT}
        hidden
        onChange={(e) => {
          const files = e.currentTarget.files ? [...e.currentTarget.files] : [];
          e.currentTarget.value = "";
          const onSelect = mediaPickCallbackRef.current;
          const pos = inlineImagePosRef.current ?? undefined;
          mediaPickCallbackRef.current = null;
          inlineImagePosRef.current = null;
          if (files.length === 0) return;
          if (onSelect) {
            void adminApi
              .uploadMedia(files[0]!)
              .then((media) => {
                onSelect({ url: media.url, id: media.id, originalName: media.originalName });
                toast(t(locale, "adminMediaUploaded"), "success");
              })
              .catch((error) => {
                if (error instanceof AdminApiError && error.status === 401) {
                  setSessionExpired(true);
                  return;
                }
                toast(t(locale, "errorGeneric"), "error");
              });
            return;
          }
          if (editor) {
            void uploadAndInsertMedia(files, editor, pos);
          }
        }}
      />

      <EditorFloatingMenus
        editor={editor}
        locale={locale}
        menusRef={menusRef}
        disabled={
          reloading ||
          settingsOpen ||
          previewOpen ||
          publishOpen ||
          replaceConfirmOpen ||
          discardOpen ||
          withdrawOpen ||
          deleteOpen ||
          leaveOpen
        }
        onPickInlineImage={(pos) => openMediaPicker("image", { position: pos })}
        onPickInlineAudio={(pos) => openMediaPicker("audio", { position: pos })}
        onPickInlineVideo={(pos) => openMediaPicker("video", { position: pos })}
      />

      <PostSettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        locale={locale}
        disabled={actionBusy}
        reloadGen={reloadGen}
        values={manuscript}
        confirmProtection={
          reviewProtection
            ? () => {
                setReviewProtection(false);
                setSettingsOpen(false);
              }
            : undefined
        }
        categoryTree={availableCategoryTree}
        availableTags={availableTags}
        slugError={slugError}
        slugInputRef={slugInputRef}
        onChange={patchManuscript}
        onTagCreated={(tag) => setAvailableTags((prev) => [...prev, tag])}
      />

      <Dialog
        open={publishOpen}
        onClose={() => !actionBusy && setPublishOpen(false)}
        dismissible={!actionBusy}
        title={t(locale, "editorPublishTiming")}
        id="dialog-editor-publish"
      >
        <div className="editor-publish-panel">
          <div className="editor-publish-summary">
            <strong>{manuscript.title.trim() || t(locale, "untitled")}</strong>
            <span className="meta">
              /posts/{manuscript.slug.trim() || "auto"}
              {categoryName ? ` · ${categoryName}` : ""}
            </span>
          </div>

          <SegmentedControl
            groupId="publish-timing"
            ariaLabel={t(locale, "editorPublishTiming")}
            value={publishTiming}
            onChange={(next) => {
              setPublishTiming(next);
              setScheduleError(null);
            }}
            options={[
              { value: "now", label: t(locale, "editorPublishNow") },
              { value: "schedule", label: t(locale, "editorPublishScheduled") },
            ]}
          />

          {publishTiming === "schedule" ? (
            <Field
              label={t(locale, "editorMetaSchedule")}
              htmlFor="publish-schedule-input"
              hint={tf(locale, "editorLocalTimezoneHint", { tz: localTimeZone })}
              error={scheduleError}
              required
            >
              <input
                id="publish-schedule-input"
                type="datetime-local"
                value={scheduleDraft}
                disabled={actionBusy}
                aria-invalid={scheduleError ? "true" : undefined}
                aria-describedby={getFieldDescribedBy("publish-schedule-input", {
                  hint: true,
                  error: Boolean(scheduleError),
                })}
                onChange={(e) => {
                  const val = e.currentTarget.value;
                  setScheduleDraft(val);
                  if (scheduleError) setScheduleError(null);
                }}
              />
            </Field>
          ) : null}

          <div className="editor-publish-actions">
            <Button disabled={actionBusy} onClick={() => setPublishOpen(false)}>
              {t(locale, "cancel")}
            </Button>
            <Button
              variant="primary"
              disabled={actionBusy}
              onClick={() => void handlePublish(publishTiming, scheduleDraft)}
            >
              <Icon icon={Send} size={14} />
              {publishTiming === "schedule"
                ? t(locale, "editorPublishScheduled")
                : isPublished && !isScheduled
                  ? t(locale, "editorActionUpdate")
                  : t(locale, "editorPublishNow")}
            </Button>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        open={replaceConfirmOpen}
        onClose={() => setReplaceConfirmOpen(false)}
        onConfirm={() => {
          setReplaceConfirmOpen(false);
          void performSave({ force: true });
        }}
        title={t(locale, "editorConflictReplaceTitle")}
        message={t(locale, "editorConflictReplaceConfirm")}
        confirmLabel={t(locale, "editorConflictReplaceServer")}
        destructive
        busy={actionBusy}
      />

      <PreviewDialog
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        locale={locale}
        title={manuscript.title}
        excerpt={manuscript.excerpt}
        categoryName={categoryName}
        cover={manuscript.cover as MediaSummary | null}
        contentJson={manuscript.contentJson}
        liveSlug={liveSlug}
      />

      <ConfirmDialog
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        onConfirm={() => void handleConfirmDiscard()}
        title={t(locale, "editorActionDiscard")}
        message={t(
          locale,
          isPublished ? "editorDiscardConfirmPublished" : "editorDiscardConfirmDraft",
        )}
        destructive
        busy={actionBusy}
      />

      <ConfirmDialog
        open={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        onConfirm={() => void handleConfirmWithdraw()}
        title={t(locale, isScheduled ? "editorCancelSchedule" : "editorActionWithdraw")}
        message={
          isScheduled
            ? t(locale, "adminArticleCancelScheduleConfirm")
            : tf(locale, "adminArticleWithdrawConfirm", {
                title: manuscript.title.trim() || t(locale, "untitled"),
              })
        }
        busy={actionBusy}
      />

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void handleConfirmDelete()}
        title={t(locale, "editorActionDelete")}
        message={tf(locale, "editorDeleteConfirm", {
          title: manuscript.title.trim() || t(locale, "untitled"),
        })}
        destructive
        busy={actionBusy}
      />

      <ConfirmDialog
        open={leaveOpen}
        onClose={() => {
          setLeaveOpen(false);
        }}
        onConfirm={handleConfirmLeave}
        title={t(locale, "editorStatusUnsaved")}
        message={t(locale, "editorLeaveConfirm")}
        destructive
      />
    </>
  );
}
