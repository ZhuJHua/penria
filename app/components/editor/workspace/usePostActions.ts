import type { Ref } from "vue";
import type { AdminPostRevisionSummary, RestorePostRevisionWarnings } from "#shared/contracts";
import { type Locale, t, tf } from "#shared/i18n/admin";
import type { FeedbackTone } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { fromDatetimeLocal, isScheduledTime } from "~/utils/format";
import { isValidSlug } from "~/utils/validation";
import { extractManuscript, type PostDraftController } from "./usePostDraft";

export type RestoreRevisionResult =
  { status: "restored" } | { status: "missing" } | { status: "aborted" };

export interface UsePostActionsOptions {
  draft: PostDraftController;
  locale: Ref<Locale>;
  toast: (message: string, tone?: FeedbackTone) => void;
  onOpenSettings: () => void;
  onFocusSlug: () => void;
  onClosePublish: () => void;
  onCloseHistory: () => void;
  onCloseWithdraw: () => void;
  onCloseDiscard: () => void;
  onCloseDelete: () => void;
  onScheduleError: (message: string | null) => void;
  onFocusScheduleInput: () => void;
}

function formatRestoreWarnings(locale: Locale, warnings: RestorePostRevisionWarnings): string[] {
  const parts: string[] = [];
  if (warnings.droppedCover) parts.push(t(locale, "editorHistoryWarnCover"));
  if (warnings.droppedCategory) parts.push(t(locale, "editorHistoryWarnCategory"));
  if (warnings.droppedTagCount > 0) {
    parts.push(tf(locale, "editorHistoryWarnTags", { count: warnings.droppedTagCount }));
  }
  if (warnings.droppedMediaCount > 0) {
    parts.push(tf(locale, "editorHistoryWarnMedia", { count: warnings.droppedMediaCount }));
  }
  return parts;
}

export function usePostActions(options: UsePostActionsOptions) {
  const { draft, locale, toast } = options;

  async function handleReloadLatest() {
    if (!draft.beginAction()) return;
    draft.reloading.value = true;
    draft.reloadGen.value += 1;
    try {
      const reloadSeq = draft.getEditSeq();
      await draft.settleInFlightSave();
      const current = draft.postMeta.value;
      if (!current) return;
      const { post } = await adminApi.getPost(current.id);
      if (draft.getEditSeq() !== reloadSeq) {
        draft.showConflict();
        return;
      }
      draft.loadManuscript(post);
      toast(t(locale.value, "editorReloaded"), "success");
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        draft.sessionExpired.value = true;
      } else {
        toast(t(locale.value, "errorGeneric"), "error");
      }
    } finally {
      draft.reloading.value = false;
      draft.finishAction();
    }
  }

  async function handlePublish(mode: "now" | "schedule", publishAtLocal: string) {
    if (draft.isActionInFlight() || draft.conflict.value) return;
    const pastScheduleMsg = t(locale.value, "scheduleTimePast");
    if (mode === "schedule" && !isScheduledTime(publishAtLocal)) {
      options.onScheduleError(
        publishAtLocal.trim() ? pastScheduleMsg : t(locale.value, "editorMetaScheduleHint"),
      );
      options.onFocusScheduleInput();
      return;
    }

    options.onScheduleError(null);
    if (!draft.beginAction()) return;
    try {
      await draft.settleInFlightSave();
      if (draft.conflict.value) return;
      let current = draft.postMeta.value;
      if (!current) {
        current = await draft.performSave({ allowDuringAction: true });
        if (!current || draft.conflict.value) return;
      }
      if (mode === "schedule" && !isScheduledTime(publishAtLocal)) {
        options.onScheduleError(pastScheduleMsg);
        options.onFocusScheduleInput();
        return;
      }
      const submittedSeq = draft.getEditSeq();
      const state = draft.manuscript.value;
      const submittedProtection = draft.getProtectionSeq();
      const accessPassword = draft.getPendingPassword();
      const cleanSlug = state.slug.trim().toLowerCase();
      const targetPublishedAt =
        mode === "schedule"
          ? fromDatetimeLocal(publishAtLocal)
          : current.status === "published" && current.effectiveStatus !== "scheduled"
            ? current.publishedAt
            : null;
      const { post } = await adminApi.publishPost(current.id, {
        title: state.title.trim(),
        ...(cleanSlug && isValidSlug(cleanSlug) ? { slug: cleanSlug } : {}),
        excerpt: state.excerpt,
        coverMediaId: state.cover?.id ?? null,
        categoryId: state.categoryId,
        tagIds: state.tags.map((item) => item.id),
        contentJson: state.contentJson,
        publishedAt: targetPublishedAt,
        ...(mode === "schedule" ? { requireFuture: true } : {}),
        visibility: state.visibility,
        accessPassword,
        allowComments: state.allowComments,
        pinned: state.pinned,
        expectedVersion: current.version,
        expectedDraftVersion: current.draftVersion,
      });
      draft.syncProtection(post, submittedProtection);
      draft.postMeta.value = post;
      draft.conflict.value = false;
      draft.sessionExpired.value = false;
      draft.slugError.value = null;
      options.onClosePublish();
      toast(
        t(
          locale.value,
          post.effectiveStatus === "scheduled" ? "editorScheduleSuccess" : "editorPublishSuccess",
        ),
        post.effectiveStatus === "scheduled" ? "info" : "success",
      );
      if (draft.getEditSeq() === submittedSeq) {
        draft.manuscript.value = extractManuscript(post);
        draft.dirty.value = false;
        draft.savePhase.value = "saved";
      } else {
        draft.markQueuedAgain();
      }
    } catch (error) {
      if (error instanceof AdminApiError) {
        if (error.status === 401) {
          options.onClosePublish();
          draft.sessionExpired.value = true;
          return;
        }
        if (error.code === "schedule_time_past") {
          options.onScheduleError(pastScheduleMsg);
          options.onFocusScheduleInput();
          return;
        }
        if (error.code === "slug_conflict") {
          options.onClosePublish();
          options.onOpenSettings();
          draft.slugError.value = t(locale.value, "slugTaken");
          options.onFocusSlug();
          return;
        }
        if (error.code === "invalid_slug") {
          options.onClosePublish();
          options.onOpenSettings();
          draft.slugError.value = t(locale.value, "editorMetaSlugHint");
          options.onFocusSlug();
          return;
        }
        if (error.code === "stale_tags") {
          await draft.handleStaleTags();
          return;
        }
        if (error.code === "version_conflict" || error.code === "draft_conflict") {
          options.onClosePublish();
          draft.conflict.value = true;
          toast(t(locale.value, "editorConflict"), "error");
          return;
        }
        toast(error.message, "error");
      } else {
        toast(t(locale.value, "errorGeneric"), "error");
      }
    } finally {
      draft.finishAction();
    }
  }

  async function handleConfirmWithdraw() {
    if (draft.conflict.value || !draft.beginAction()) return;
    draft.reloading.value = true;
    try {
      await draft.settleInFlightSave();
      if (draft.conflict.value) return;
      const current = draft.dirty.value
        ? await draft.performSave({ allowDuringAction: true })
        : draft.postMeta.value;
      if (!current || draft.conflict.value) return;
      const submittedSeq = draft.getEditSeq();
      const { post } = await adminApi.withdrawPost(current.id, {
        expectedVersion: current.version,
        expectedDraftVersion: current.draftVersion,
      });
      if (submittedSeq !== draft.getEditSeq()) {
        draft.showConflict();
        return;
      }
      draft.reloadGen.value += 1;
      draft.loadManuscript(post);
      toast(t(locale.value, "editorWithdrawSuccess"), "info");
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        draft.sessionExpired.value = true;
      } else if (error instanceof AdminApiError && error.status === 409) {
        draft.showConflict();
      } else {
        toast(t(locale.value, "errorGeneric"), "error");
      }
    } finally {
      options.onCloseWithdraw();
      draft.reloading.value = false;
      draft.finishAction();
    }
  }

  async function handleConfirmDiscard() {
    if (!draft.beginAction()) return;
    draft.reloadGen.value += 1;
    try {
      await draft.settleInFlightSave();
      const current = draft.postMeta.value;
      if (!current) {
        draft.resetEmptyDraft();
        options.onCloseDiscard();
        toast(t(locale.value, "editorDiscarded"), "info");
        return;
      }

      const result = await adminApi.discardPostDraft(current.id, {
        expectedStatus: current.status === "published" ? "published" : "draft",
        expectedVersion: current.version,
        expectedDraftVersion: current.draftVersion,
      });

      if (result.deleted) {
        options.onCloseDiscard();
        draft.markAllowLeave();
        window.location.assign("/admin");
        return;
      }

      draft.loadManuscript(result.post);
      options.onCloseDiscard();
      toast(t(locale.value, "editorDiscarded"), "info");
    } catch (error) {
      options.onCloseDiscard();
      if (error instanceof AdminApiError && error.status === 401) {
        draft.sessionExpired.value = true;
      } else if (error instanceof AdminApiError && error.status === 409) {
        draft.showConflict();
        toast(t(locale.value, "editorConflict"), "error");
      } else {
        toast(t(locale.value, "errorGeneric"), "error");
      }
    } finally {
      draft.finishAction();
    }
  }

  async function handleConfirmDelete() {
    const current = draft.postMeta.value;
    if (!current || !draft.beginAction()) return;
    try {
      await draft.settleInFlightSave();
      await adminApi.deletePost(current.id);
      options.onCloseDelete();
      draft.markAllowLeave();
      window.location.assign("/admin");
    } catch (error) {
      options.onCloseDelete();
      if (error instanceof AdminApiError && error.status === 401) {
        draft.sessionExpired.value = true;
      } else {
        toast(t(locale.value, "errorGeneric"), "error");
      }
    } finally {
      draft.finishAction();
    }
  }

  async function handleCreateSnapshot(label?: string): Promise<AdminPostRevisionSummary | null> {
    if (draft.conflict.value || !draft.beginAction()) return null;
    try {
      await draft.settleInFlightSave();
      if (draft.conflict.value) {
        options.onCloseHistory();
        toast(t(locale.value, "editorConflict"), "error");
        return null;
      }
      const current = draft.dirty.value
        ? await draft.performSave({ allowDuringAction: true })
        : draft.postMeta.value;
      if (!current || draft.conflict.value || draft.dirty.value) {
        if (draft.sessionExpired.value) {
          options.onCloseHistory();
        } else if (draft.conflict.value) {
          options.onCloseHistory();
          toast(t(locale.value, "editorConflict"), "error");
        } else {
          toast(t(locale.value, "editorHistorySaveRequired"), "error");
        }
        return null;
      }
      const trimmed = label?.trim();
      const { revision } = await adminApi.createPostRevision(
        current.id,
        trimmed ? { label: trimmed } : {},
      );
      toast(t(locale.value, "editorHistorySnapshotSaved"), "success");
      return revision;
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        options.onCloseHistory();
        draft.sessionExpired.value = true;
      } else if (error instanceof AdminApiError) {
        toast(error.message, "error");
      } else {
        toast(t(locale.value, "errorGeneric"), "error");
      }
      return null;
    } finally {
      draft.finishAction();
    }
  }

  async function handleRestoreRevision(revisionId: string): Promise<RestoreRevisionResult> {
    if (draft.conflict.value || !draft.beginAction()) return { status: "aborted" };
    draft.reloading.value = true;
    try {
      await draft.settleInFlightSave();
      if (draft.conflict.value) {
        options.onCloseHistory();
        toast(t(locale.value, "editorConflict"), "error");
        return { status: "aborted" };
      }
      const current = draft.dirty.value
        ? await draft.performSave({ allowDuringAction: true })
        : draft.postMeta.value;
      if (!current || draft.conflict.value || draft.dirty.value) {
        if (draft.sessionExpired.value) {
          options.onCloseHistory();
        } else if (draft.conflict.value) {
          options.onCloseHistory();
          toast(t(locale.value, "editorConflict"), "error");
        } else {
          toast(t(locale.value, "editorHistorySaveRequired"), "error");
        }
        return { status: "aborted" };
      }
      const submittedSeq = draft.getEditSeq();
      const res = await adminApi.restorePostRevision(current.id, revisionId, {
        expectedVersion: current.version,
        expectedDraftVersion: current.draftVersion,
      });
      if (draft.getEditSeq() !== submittedSeq) {
        draft.showConflict();
        options.onCloseHistory();
        toast(t(locale.value, "editorConflict"), "error");
        return { status: "aborted" };
      }
      draft.reloadGen.value += 1;
      draft.loadManuscript(res.post);
      options.onCloseHistory();
      const warningParts = formatRestoreWarnings(locale.value, res.warnings);
      if (warningParts.length > 0) {
        const sep = locale.value === "zh-CN" ? "、" : ", ";
        toast(
          tf(locale.value, "editorHistoryRestoredWithWarnings", {
            details: warningParts.join(sep),
          }),
          "warning",
        );
      } else {
        toast(t(locale.value, "editorHistoryRestored"), "success");
      }
      return { status: "restored" };
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        options.onCloseHistory();
        draft.sessionExpired.value = true;
        return { status: "aborted" };
      }
      if (error instanceof AdminApiError && error.status === 409) {
        draft.showConflict();
        options.onCloseHistory();
        toast(t(locale.value, "editorConflict"), "error");
        return { status: "aborted" };
      }
      if (
        error instanceof AdminApiError &&
        error.status === 404 &&
        error.code === "revision_not_found"
      ) {
        toast(t(locale.value, "editorHistoryMissing"), "warning");
        return { status: "missing" };
      }
      if (error instanceof AdminApiError) {
        toast(error.message, "error");
      } else {
        toast(t(locale.value, "errorGeneric"), "error");
      }
      return { status: "aborted" };
    } finally {
      draft.reloading.value = false;
      draft.finishAction();
    }
  }

  return {
    handleReloadLatest,
    handlePublish,
    handleConfirmWithdraw,
    handleConfirmDiscard,
    handleConfirmDelete,
    handleCreateSnapshot,
    handleRestoreRevision,
  };
}
