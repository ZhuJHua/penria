import { computed, type Ref, ref } from "vue";
import type {
  AdminPostDetail,
  CategorySummary,
  CategoryTreeNode,
  TagSummary,
} from "#shared/contracts";
import { countDocWords, EMPTY_PENRIA_DOC, normalizePenriaDoc } from "#shared/editor/tiptap";
import { type Locale, t } from "#shared/i18n/admin";
import type { TiptapDoc } from "#shared/schema";
import type { FeedbackTone } from "~/stores/toast";
import { AdminApiError, adminApi, extractIdempotencyConflict } from "~/utils/admin-api";
import { createIdempotencyKey, fromDatetimeLocal, toDatetimeLocal } from "~/utils/format";
import { isValidSlug } from "~/utils/validation";
import type { PostSettingsValues } from "../PostSettingsDialog.vue";
import { draftProtection, protectionChanged } from "../post-protection";

export interface ManuscriptState extends PostSettingsValues {
  title: string;
  contentJson: TiptapDoc;
}

export type SavePhase = "idle" | "saving" | "saved" | "unsaved" | "error";

export function extractManuscript(post: AdminPostDetail | null): ManuscriptState {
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

export interface UsePostDraftOptions {
  initialPost: AdminPostDetail | null;
  categories: CategorySummary[];
  categoryTree: CategoryTreeNode[];
  tags: TagSummary[];
  locale: Ref<Locale>;
  toast: (message: string, tone?: FeedbackTone) => void;
  onCreated: (id: string) => void;
  onOpenSettings: () => void;
  onClosePublish: () => void;
}

export function usePostDraft(options: UsePostDraftOptions) {
  const { locale, toast } = options;

  const postMeta = ref<AdminPostDetail | null>(options.initialPost);
  const manuscript = ref<ManuscriptState>(extractManuscript(options.initialPost));
  const availableCategories = ref<CategorySummary[]>([...options.categories]);
  const availableCategoryTree = ref<CategoryTreeNode[]>([...options.categoryTree]);
  const availableTags = ref<TagSummary[]>([...options.tags]);

  const editorKey = ref(0);
  const savePhase = ref<SavePhase>(options.initialPost ? "saved" : "idle");
  const dirty = ref(false);
  const conflict = ref(Boolean(options.initialPost?.draftConflict));
  const sessionExpired = ref(false);
  const actionBusy = ref(false);
  const reloading = ref(false);
  const reloadGen = ref(0);
  const slugError = ref<string | null>(null);
  const reviewProtection = ref(false);

  let protectionSeq = 0;
  let pendingPassword: string | null | undefined;
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let inFlightSave: Promise<AdminPostDetail | null> | null = null;
  let actionInFlight = false;
  let queuedAgain = false;
  let suppressRequeue = false;
  let editSeq = 0;
  let allowLeave = false;
  const createKey = createIdempotencyKey();

  const stats = computed(() => countDocWords(manuscript.value.contentJson));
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

  function shouldBlockNavigation(): boolean {
    return (
      !allowLeave && (dirty.value || conflict.value || inFlightSave !== null || actionInFlight)
    );
  }

  function hasPendingSaveTimer(): boolean {
    return saveTimer !== null;
  }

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

  async function handleStaleTags() {
    options.onOpenSettings();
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
    options.onClosePublish();
    options.onOpenSettings();
  }

  function performSave(
    saveOptions: { force?: boolean; allowDuringAction?: boolean } = {},
  ): Promise<AdminPostDetail | null> {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (reviewProtection.value || (conflict.value && !saveOptions.force)) {
      return Promise.resolve(null);
    }
    if (actionInFlight && !saveOptions.allowDuringAction) {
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
          const hasInvalidSlug = Boolean(trimmedSlug && !isValidSlug(trimmedSlug));
          const validSlugValue = trimmedSlug && !hasInvalidSlug ? trimmedSlug : undefined;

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
              options.onCreated(post.id);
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
              options.onCreated(existing.id);
              dirty.value = true;
              if (!trimmedSlug && existing.slug && !manuscript.value.slug) {
                manuscript.value = { ...manuscript.value, slug: existing.slug };
              }
              const unmodifiedSinceCreate =
                existing.version === initialVersion &&
                existing.draftVersion === initialDraftVersion;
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
            const base = saveOptions.force ? (await adminApi.getPost(current.id)).post : current;
            if (saveOptions.force && protectionChanged(current, base)) {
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
          if (!hasInvalidSlug) {
            slugError.value = null;
          } else {
            slugError.value = t(locale.value, "editorMetaSlugHint");
          }
          if (editSeq === submittedSeq) {
            if (hasInvalidSlug) {
              dirty.value = true;
              savePhase.value = "error";
            } else {
              dirty.value = false;
              savePhase.value = "saved";
            }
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
            options.onOpenSettings();
            slugError.value = t(locale.value, "editorMetaSlugHint");
            savePhase.value = "error";
            return null;
          }
          if (error.code === "slug_conflict") {
            options.onOpenSettings();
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

  function beginAction(): boolean {
    if (actionInFlight) return false;
    actionInFlight = true;
    actionBusy.value = true;
    return true;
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

  function resetEmptyDraft() {
    pendingPassword = undefined;
    manuscript.value = extractManuscript(null);
    editorKey.value += 1;
    dirty.value = false;
  }

  function markAllowLeave() {
    allowLeave = true;
    cancelPendingSave();
    dirty.value = false;
    conflict.value = false;
  }

  function markQueuedAgain() {
    queuedAgain = true;
  }

  return {
    postMeta,
    manuscript,
    availableCategories,
    availableCategoryTree,
    availableTags,
    editorKey,
    savePhase,
    dirty,
    conflict,
    sessionExpired,
    actionBusy,
    reloading,
    reloadGen,
    slugError,
    reviewProtection,
    stats,
    isPublished,
    isScheduled,
    hasUnpublished,
    canDiscard,
    categoryName,
    liveSlug,
    statusText,
    statusTone,
    saveTone,
    saveLabel,
    publishLabel,
    isActionInFlight: () => actionInFlight,
    getEditSeq: () => editSeq,
    getProtectionSeq: () => protectionSeq,
    getPendingPassword: () => pendingPassword,
    shouldBlockNavigation,
    hasPendingSaveTimer,
    cancelPendingSave,
    settleInFlightSave,
    handleStaleTags,
    showConflict,
    syncProtection,
    performSave,
    patchManuscript,
    loadManuscript,
    resetEmptyDraft,
    beginAction,
    finishAction,
    markAllowLeave,
    markQueuedAgain,
  };
}

export type PostDraftController = ReturnType<typeof usePostDraft>;
