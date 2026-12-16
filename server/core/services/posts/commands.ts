import type { AdminPostDetail, DiscardDraftResult } from "../../../../shared/contracts";
import {
  type CreatePostInput,
  createPostSchema,
  type DiscardDraftInput,
  discardDraftSchema,
  type PublishPostInput,
  publishPostSchema,
  type UpdatePostDraftInput,
  updatePostDraftSchema,
  type WithdrawPostInput,
} from "../../../../shared/schema";
import type { Repositories } from "../../db/repositories/types";
import { PostError } from "../../errors";
import type { PublicReadCache } from "../../providers/cache/read-cache";
import type { StorageProvider } from "../../providers/storage/types";
import { parseSchemaOnce } from "../../validation";
import {
  EMPTY_TIPTAP_DOC,
  measureDocument,
  renderDocumentForStorage,
  resolveDocumentTitle,
} from "../documents";
import { hashPostPassword, type PostAccessService } from "../post-access";
import { toAdminDetail } from "./admin";
import { type PostScheduleState, updateNextScheduled } from "./scheduling";

export interface PostCommandDeps {
  repositories: Repositories;
  storage: StorageProvider;
  baseOrigin?: string;
  readCache: PublicReadCache;
  access: PostAccessService;
  scheduleState: PostScheduleState;
  syncSearch: (options?: { postId?: string; reindex?: boolean; now?: Date }) => Promise<void>;
}

async function passwordChange(password: string | null | undefined) {
  return password == null ? password : hashPostPassword(password);
}

async function notifyPublicationChanged(
  deps: PostCommandDeps,
  postId: string,
  nextScheduledAt: Date | null,
  nowMs: number,
) {
  updateNextScheduled(deps.scheduleState, nextScheduledAt, nowMs);
  deps.scheduleState.publishedStatsCache = null;
  await deps.readCache.invalidate("posts", "taxonomy");
  await deps.syncSearch({ postId });
}

async function lookupIdempotentCreate(
  deps: PostCommandDeps,
  scopeKey: string,
  requestHash: string,
  now: Date,
): Promise<{
  post: AdminPostDetail;
  initialVersion: number;
  initialDraftVersion: number;
} | null> {
  const existingKey = await deps.repositories.idempotency.get(scopeKey, now);
  if (!existingKey) return null;
  const saved = existingKey.responseJson as {
    postId?: string;
    initialVersion?: number;
    initialDraftVersion?: number;
  } | null;
  const initialVersion = saved?.initialVersion ?? 1;
  const initialDraftVersion = saved?.initialDraftVersion ?? 1;
  const existingPost = saved?.postId
    ? await deps.repositories.posts.findById(saved.postId)
    : undefined;
  const activeDetail =
    existingPost && existingPost.status !== "deleted"
      ? await toAdminDetail(deps, existingPost)
      : null;
  if (existingKey.requestHash !== requestHash) {
    throw new PostError(
      "idempotency_mismatch",
      409,
      "Request payload differs for existing idempotency key",
      activeDetail ? { post: activeDetail, initialVersion, initialDraftVersion } : undefined,
    );
  }
  if (!activeDetail) {
    throw new PostError(
      "idempotency_deleted",
      409,
      "Post created with this idempotency key was already deleted",
    );
  }
  return { post: activeDetail, initialVersion, initialDraftVersion };
}

export async function createPostWithIdempotency(
  deps: PostCommandDeps,
  authorId: string,
  rawInput: CreatePostInput,
  idempotencyKey?: string,
): Promise<{
  post: AdminPostDetail;
  replayed: boolean;
  initialVersion: number;
  initialDraftVersion: number;
}> {
  const { accessPassword, ...input } = parseSchemaOnce(createPostSchema, rawInput);
  const trimmedKey = idempotencyKey?.trim();
  if (trimmedKey && trimmedKey.length > 128) {
    throw new PostError(
      "invalid_idempotency_key",
      400,
      "Idempotency key must be at most 128 characters",
    );
  }
  const scopeKey = trimmedKey ? `post:create:${authorId}:${trimmedKey}` : null;
  const requestHash = scopeKey ? deps.access.requestHash({ ...input, accessPassword }) : null;

  if (scopeKey && requestHash) {
    const preExisting = await lookupIdempotentCreate(deps, scopeKey, requestHash, new Date());
    if (preExisting) return { ...preExisting, replayed: true };
  }

  const contentJson = input.contentJson ?? EMPTY_TIPTAP_DOC;
  const title = resolveDocumentTitle(input.title, contentJson);
  if (input.status === "published" && !title) {
    throw new PostError("title_required", 400, "Title is required to publish");
  }

  const rendered =
    input.status === "published"
      ? await renderDocumentForStorage(contentJson, title, deps.storage)
      : undefined;
  const draftStats = input.status === "published" ? undefined : measureDocument(contentJson);

  const passwordHash = await passwordChange(accessPassword);
  const now = new Date();
  const result = await deps.repositories.posts.createAtomic({
    passwordHash,
    authorId,
    input,
    title,
    contentJson,
    rendered,
    draftStats,
    idempotency: scopeKey && requestHash ? { scopeKey, requestHash } : undefined,
    baseOrigin: deps.baseOrigin,
    now,
  });

  if (result.kind === "idempotency_mismatch") {
    const activeDetail = result.post ? await toAdminDetail(deps, result.post) : null;
    throw new PostError(
      "idempotency_mismatch",
      409,
      "Request payload differs for existing idempotency key",
      activeDetail
        ? {
            post: activeDetail,
            initialVersion: result.initialVersion,
            initialDraftVersion: result.initialDraftVersion,
          }
        : undefined,
    );
  }

  if (result.kind === "replayed") {
    return {
      post: await toAdminDetail(deps, result.post),
      replayed: true,
      initialVersion: result.initialVersion,
      initialDraftVersion: result.initialDraftVersion,
    };
  }

  if (result.post.status === "published") {
    await notifyPublicationChanged(
      deps,
      result.post.id,
      result.nextScheduledAt ?? null,
      now.getTime(),
    );
  }

  return {
    post: await toAdminDetail(deps, result.post),
    replayed: false,
    initialVersion: result.initialVersion,
    initialDraftVersion: result.initialDraftVersion,
  };
}

export async function savePostDraft(
  deps: PostCommandDeps,
  id: string,
  rawInput: UpdatePostDraftInput,
): Promise<AdminPostDetail> {
  const { accessPassword, ...input } = parseSchemaOnce(updatePostDraftSchema, rawInput);
  const post = await deps.repositories.posts.saveDraftAtomic({
    passwordHash: await passwordChange(accessPassword),
    id,
    input,
    baseOrigin: deps.baseOrigin,
  });
  if (post.status === "published" && input.pinned !== undefined) {
    await deps.readCache.invalidate("posts");
  }
  return toAdminDetail(deps, post);
}

export async function publishPost(
  deps: PostCommandDeps,
  id: string,
  rawInput: PublishPostInput = {},
): Promise<AdminPostDetail> {
  const input = parseSchemaOnce(publishPostSchema, rawInput);
  const initial = await deps.repositories.posts.findById(id);
  if (!initial || initial.status === "deleted") {
    throw new PostError("not_found", 404, "Post not found");
  }

  const expectedVersion = input.expectedVersion ?? initial.version;
  const expectedDraftVersion = input.expectedDraftVersion ?? initial.draftVersion;

  if (initial.version !== expectedVersion) {
    throw new PostError("version_conflict", 409, "Post was modified concurrently", {
      currentVersion: initial.version,
      currentDraftVersion: initial.draftVersion,
    });
  }
  if (initial.draftVersion !== expectedDraftVersion) {
    throw new PostError("draft_conflict", 409, "Draft was modified concurrently", {
      currentVersion: initial.version,
      currentDraftVersion: initial.draftVersion,
    });
  }

  // Resolve the exact candidate snapshot & document BEFORE rendering so the committed payload
  // always matches what was rendered (CAS rejects any concurrent draft mutation during render).
  const snap = initial.draftSnapshotJson;
  const candidateDoc = input.contentJson ?? snap?.contentJson ?? initial.contentJson;
  const candidateTitle = resolveDocumentTitle(
    input.title ?? snap?.title ?? initial.title,
    candidateDoc,
  );
  if (!candidateTitle) {
    throw new PostError("title_required", 400, "Title is required to publish");
  }
  const candidateRawSlug = input.slug?.trim() || snap?.slug?.trim() || initial.slug;
  const candidateCoverId =
    input.coverMediaId !== undefined
      ? input.coverMediaId
      : snap
        ? snap.coverMediaId
        : initial.coverMediaId;
  const candidateCategoryId =
    input.categoryId !== undefined ? input.categoryId : snap ? snap.categoryId : initial.categoryId;
  const candidateAllowComments =
    input.allowComments ?? snap?.allowComments ?? initial.allowComments;
  const candidatePinned = input.pinned ?? snap?.pinned ?? initial.pinned;
  const candidateExcerptRaw = (input.excerpt ?? snap?.excerpt ?? initial.excerpt).trim();
  const candidatePublishedAt =
    input.publishedAt !== undefined
      ? input.publishedAt
      : snap && snap.publishedAt !== undefined
        ? snap.publishedAt
        : undefined;

  const assertFutureSchedule = (nowMs: number) => {
    if (!input.requireFuture) return;
    if (candidatePublishedAt === null || candidatePublishedAt === undefined) {
      throw new PostError(
        "schedule_time_past",
        400,
        "Scheduled publish time must be in the future",
      );
    }
    const scheduledMs = Date.parse(candidatePublishedAt);
    if (!Number.isFinite(scheduledMs) || scheduledMs <= nowMs) {
      throw new PostError(
        "schedule_time_past",
        400,
        "Scheduled publish time must be in the future",
      );
    }
  };
  assertFutureSchedule(Date.now());

  // Render outside the DB write transaction so the lock stays brief.
  const rendered = await renderDocumentForStorage(candidateDoc, candidateTitle, deps.storage);
  const candidatePasswordHash = await passwordChange(input.accessPassword);
  const now = new Date();
  assertFutureSchedule(now.getTime());
  const { post, nextScheduledAt } = await deps.repositories.posts.publishAtomic({
    candidateVisibility: input.visibility,
    candidatePasswordHash,
    id,
    expectedVersion,
    expectedDraftVersion,
    candidateTitle,
    candidateRawSlug,
    candidateExcerptRaw,
    candidateCoverId,
    candidateCategoryId,
    candidateAllowComments,
    candidatePinned,
    candidatePublishedAt,
    candidateDoc,
    tagIds: input.tagIds,
    tags: input.tags,
    rendered,
    baseOrigin: deps.baseOrigin,
    now,
  });

  await notifyPublicationChanged(deps, post.id, nextScheduledAt, now.getTime());
  return toAdminDetail(deps, post);
}

export async function withdrawPost(
  deps: PostCommandDeps,
  id: string,
  input: WithdrawPostInput = {},
): Promise<AdminPostDetail> {
  const { post, nextScheduledAt } = await deps.repositories.posts.withdrawAtomic(
    id,
    input,
    deps.baseOrigin,
  );
  await notifyPublicationChanged(deps, id, nextScheduledAt, Date.now());
  return toAdminDetail(deps, post);
}

export async function discardPostDraft(
  deps: PostCommandDeps,
  id: string,
  rawInput: DiscardDraftInput = {},
): Promise<DiscardDraftResult> {
  const input = parseSchemaOnce(discardDraftSchema, rawInput);
  const result = await deps.repositories.posts.discardDraftAtomic(id, input, deps.baseOrigin);
  if (result.deleted) {
    await notifyPublicationChanged(deps, id, result.nextScheduledAt, Date.now());
    return { deleted: true };
  }
  updateNextScheduled(deps.scheduleState, result.nextScheduledAt, Date.now());
  return { deleted: false, post: await toAdminDetail(deps, result.post) };
}

export async function deletePost(deps: PostCommandDeps, id: string): Promise<boolean> {
  const { deleted, nextScheduledAt } = await deps.repositories.posts.deleteAtomic(
    id,
    deps.baseOrigin,
  );
  if (deleted) {
    await notifyPublicationChanged(deps, id, nextScheduledAt, Date.now());
  }
  return deleted;
}
