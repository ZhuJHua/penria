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
import type { PostRevisionSummary, Repositories, Tag } from "../../db/repositories/types";
import { PostError } from "../../errors";
import type { StorageProvider } from "../../providers/storage/types";
import { parseSchemaOnce } from "../../validation";
import { toAdminDetail } from "./admin";
import { toMediaSummary } from "./queries";

export interface PostRevisionDeps {
  repositories: Repositories;
  storage: StorageProvider;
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
  const rawLimit = options?.limit;
  const limit =
    typeof rawLimit === "number" && Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(200, Math.trunc(rawLimit)))
      : 50;
  const { revisions, hasMore } = await deps.repositories.posts.listRevisions(postId, { limit });
  return { revisions: revisions.map(toRevisionSummary), hasMore };
}

export async function getPostRevision(
  deps: PostRevisionDeps,
  postId: string,
  revisionId: string,
): Promise<AdminPostRevisionDetail> {
  const post = await deps.repositories.posts.findById(postId);
  assertActivePost(post);
  const revision = await deps.repositories.posts.findRevisionById(postId, revisionId);
  if (!revision) throw new PostError("revision_not_found", 404, "Revision not found");

  const [coverMedia, category, allTags] = await Promise.all([
    revision.coverMediaId
      ? deps.repositories.media.findById(revision.coverMediaId)
      : Promise.resolve(undefined),
    revision.categoryId
      ? deps.repositories.taxonomy.findCategoryById(revision.categoryId)
      : Promise.resolve(undefined),
    revision.tagIds.length ? deps.repositories.taxonomy.listTags() : Promise.resolve([]),
  ]);
  const tagsById = new Map(allTags.map((tag) => [tag.id, tag]));
  const tags = revision.tagIds
    .map((id) => tagsById.get(id))
    .filter((tag): tag is Tag => Boolean(tag));

  return {
    ...toRevisionSummary(revision),
    excerpt: revision.excerpt,
    contentJson: revision.contentJson,
    coverMediaId: revision.coverMediaId,
    cover: toMediaSummary(deps.storage, coverMedia),
    categoryId: revision.categoryId,
    category: category ?? null,
    tagIds: revision.tagIds,
    tags,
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
