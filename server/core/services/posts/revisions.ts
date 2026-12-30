import type {
  AdminPostRevisionDetail,
  AdminPostRevisionSummary,
  AdminPostRevisionsListResponse,
  RestorePostRevisionResponse,
} from "../../../../shared/contracts";
import {
  type CreatePostRevisionInput,
  createPostRevisionSchema,
  type RestorePostRevisionInput,
  restorePostRevisionSchema,
} from "../../../../shared/schema";
import { assertActivePost } from "../../db/repositories/post-rules";
import type { PostRevisionSummary } from "../../db/repositories/types";
import { PostError } from "../../errors";
import { parseSchemaOnce } from "../../validation";
import { type AdminPostDeps, pickTags, toAdminDetail } from "./admin";
import { toMediaSummary } from "./queries";

export interface PostRevisionDeps extends AdminPostDeps {
  baseOrigin?: string;
}

function toRevisionSummary(row: PostRevisionSummary): AdminPostRevisionSummary {
  return {
    id: row.id,
    reason: row.reason,
    label: row.label,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listPostRevisions(
  deps: PostRevisionDeps,
  postId: string,
  options?: { limit?: number },
): Promise<AdminPostRevisionsListResponse> {
  const { revisions, hasMore } = await deps.repositories.posts.listRevisions(postId, options);
  return { revisions: revisions.map(toRevisionSummary), hasMore };
}

export async function getPostRevision(
  deps: PostRevisionDeps,
  postId: string,
  revisionId: string,
): Promise<AdminPostRevisionDetail> {
  const revision = await deps.repositories.posts.findRevisionById(postId, revisionId);
  if (!revision) {
    assertActivePost(await deps.repositories.posts.findById(postId));
    throw new PostError("revision_not_found", 404, "Revision not found");
  }

  const [coverMedia, category, allTags] = await Promise.all([
    revision.coverMediaId
      ? deps.repositories.media.findById(revision.coverMediaId)
      : Promise.resolve(undefined),
    revision.categoryId
      ? deps.repositories.taxonomy.findCategoryById(revision.categoryId)
      : Promise.resolve(undefined),
    revision.tagIds.length ? deps.repositories.taxonomy.listTags() : Promise.resolve([]),
  ]);

  return {
    ...toRevisionSummary(revision),
    excerpt: revision.excerpt,
    contentJson: revision.contentJson,
    coverMediaId: revision.coverMediaId,
    cover: toMediaSummary(deps.storage, coverMedia),
    categoryId: revision.categoryId,
    category: category ?? null,
    tagIds: revision.tagIds,
    tags: pickTags(allTags, revision.tagIds),
  };
}

export async function createPostRevision(
  deps: PostRevisionDeps,
  postId: string,
  rawInput: CreatePostRevisionInput = {},
): Promise<AdminPostRevisionSummary> {
  const input = parseSchemaOnce(createPostRevisionSchema, rawInput);
  const revision = await deps.repositories.posts.createRevisionAtomic({
    postId,
    label: input.label,
  });
  return toRevisionSummary(revision);
}

export async function restorePostRevision(
  deps: PostRevisionDeps,
  postId: string,
  revisionId: string,
  rawInput: RestorePostRevisionInput,
): Promise<RestorePostRevisionResponse> {
  const input = parseSchemaOnce(restorePostRevisionSchema, rawInput);
  const { post, warnings } = await deps.repositories.posts.restoreRevisionAtomic({
    postId,
    revisionId,
    expectedVersion: input.expectedVersion,
    expectedDraftVersion: input.expectedDraftVersion,
    baseOrigin: deps.baseOrigin,
  });
  return { post: await toAdminDetail(deps, post), warnings };
}

export async function deletePostRevision(
  deps: PostRevisionDeps,
  postId: string,
  revisionId: string,
): Promise<void> {
  const deleted = await deps.repositories.posts.deleteRevision(postId, revisionId);
  if (!deleted) throw new PostError("revision_not_found", 404, "Revision not found");
}
