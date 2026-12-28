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
import {
  assertActivePost,
  assertPostVersions,
  resolveIdempotentPostCreate,
} from "../../db/repositories/post-rules";
import type { CreatePostAtomicResult, Repositories } from "../../db/repositories/types";
import { PostError } from "../../errors";
import type { ReadCache } from "../../providers/cache/read-cache";
import type { StorageProvider } from "../../providers/storage/types";
import { parseSchemaOnce } from "../../validation";
import { EMPTY_TIPTAP_DOC, renderDocumentForStorage, resolveDocumentTitle } from "../documents";
import { hashPostPassword, type PostAccessService } from "../post-access";
import { toAdminDetail } from "./admin";
import { type PostScheduleState, updateNextScheduled } from "./scheduling";

export interface PostCommandDeps {
  repositories: Repositories;
  storage: StorageProvider;
  baseOrigin?: string;
  readCache: ReadCache;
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
  deps.readCache.clear();
  await deps.syncSearch({ postId });
}

async function lookupIdempotentCreate(
  deps: PostCommandDeps,
  scopeKey: string,
  requestHash: string,
  now: Date,
) {
  const existingKey = await deps.repositories.idempotency.get(scopeKey, now);
  if (!existingKey) return null;
  const postId = (existingKey.responseJson as { postId?: string } | null)?.postId;
  const post = postId ? await deps.repositories.posts.findById(postId) : undefined;
  return resolveIdempotentPostCreate(existingKey, post, requestHash);
}

async function createResult(deps: PostCommandDeps, result: CreatePostAtomicResult) {
  const { initialVersion, initialDraftVersion } = result;
  if (result.kind === "idempotency_mismatch") {
    throw new PostError(
      "idempotency_mismatch",
      409,
      "Request payload differs for existing idempotency key",
      result.post
        ? { post: await toAdminDetail(deps, result.post), initialVersion, initialDraftVersion }
        : undefined,
    );
  }
  return {
    post: await toAdminDetail(deps, result.post),
    replayed: result.kind === "replayed",
    initialVersion,
    initialDraftVersion,
  };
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
    if (preExisting) return createResult(deps, preExisting);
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

  const passwordHash = await passwordChange(accessPassword);
  const now = new Date();
  const result = await deps.repositories.posts.createAtomic({
    passwordHash,
    authorId,
    input,
    title,
    contentJson,
    rendered,
    idempotency: scopeKey && requestHash ? { scopeKey, requestHash } : undefined,
    baseOrigin: deps.baseOrigin,
    now,
  });

  if (result.kind === "created" && result.post.status === "published") {
    await notifyPublicationChanged(
      deps,
      result.post.id,
      result.nextScheduledAt ?? null,
      now.getTime(),
    );
  }

  return createResult(deps, result);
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
  return toAdminDetail(deps, post);
}

export async function publishPost(
  deps: PostCommandDeps,
  id: string,
  rawInput: PublishPostInput = {},
): Promise<AdminPostDetail> {
  const input = parseSchemaOnce(publishPostSchema, rawInput);
  const initial = await deps.repositories.posts.findById(id);
  assertActivePost(initial);

  const expectedVersion = input.expectedVersion ?? initial.version;
  const expectedDraftVersion = input.expectedDraftVersion ?? initial.draftVersion;

  assertPostVersions(initial, { expectedVersion, expectedDraftVersion });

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
    input.publishedAt !== undefined ? input.publishedAt : snap?.publishedAt;
  const assertFutureSchedule = (nowMs: number) => {
    if (
      input.requireFuture &&
      !(candidatePublishedAt && Date.parse(candidatePublishedAt) > nowMs)
    ) {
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
