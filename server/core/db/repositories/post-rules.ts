import { isDeepStrictEqual } from "node:util";
import { isMedia, plainText, walk } from "../../../../shared/editor/schema/ast";
import {
  type DraftSnapshot,
  slugSchema,
  type TiptapDoc,
  type WithdrawPostInput,
} from "../../../../shared/schema";
import { PostError } from "../../errors";
import { autoExcerpt, creationRecord, measureDocument } from "./helpers";
import type {
  CreatePostAtomicInput,
  CreatePostAtomicResult,
  IdempotencyRecord,
  NewPost,
  Post,
  PublishPostAtomicInput,
  RenderedPostPayload,
  SaveDraftAtomicInput,
} from "./types";

type DraftInput = SaveDraftAtomicInput["input"];
type PostRefs = Pick<Post, "slug" | "coverMediaId" | "categoryId">;

export const AUTO_REVISION_INTERVAL_MS = 5 * 60 * 1000;
export const MAX_AUTO_REVISIONS_PER_POST = 30;

/** `tagIds` must be normalized so snapshots compare structurally. */
export interface RevisionSnapshot {
  title: string;
  excerpt: string;
  contentJson: TiptapDoc;
  coverMediaId: string | null;
  categoryId: string | null;
  tagIds: string[];
}

export function normalizeTagIds(tagIds: readonly string[]): string[] {
  return [...new Set(tagIds)].sort();
}

export function extractWorkingSnapshot(
  post: Post,
  liveTagIds: readonly string[],
): RevisionSnapshot {
  const source = post.draftSnapshotJson ?? post;
  return {
    title: source.title,
    excerpt: source.excerpt,
    contentJson: source.contentJson,
    coverMediaId: source.coverMediaId,
    categoryId: source.categoryId,
    tagIds: normalizeTagIds(post.draftSnapshotJson?.tagIds ?? liveTagIds),
  };
}

export function isRevisionSnapshotEqual(a: RevisionSnapshot, b: RevisionSnapshot): boolean {
  return isDeepStrictEqual(a, b);
}

function hasDocContent(doc: TiptapDoc): boolean {
  if (plainText(doc).trim().length > 0) return true;
  let nonEmpty = false;
  walk(doc, (node) => {
    if (isMedia(node) || node.type === "horizontalRule" || node.type === "table") {
      nonEmpty = true;
    }
  });
  return nonEmpty;
}

export function isEmptyRevisionSnapshot(snapshot: RevisionSnapshot): boolean {
  return (
    snapshot.title.trim() === "" &&
    snapshot.excerpt.trim() === "" &&
    snapshot.coverMediaId === null &&
    snapshot.categoryId === null &&
    snapshot.tagIds.length === 0 &&
    !hasDocContent(snapshot.contentJson)
  );
}

export const clearedDraft = {
  draftSnapshotJson: null,
  draftPasswordHash: null,
  draftBaseVersion: null,
  draftUpdatedAt: null,
};

export function assertActivePost<T extends Pick<Post, "status">>(
  post: T | undefined,
): asserts post is T {
  if (!post || post.status === "deleted") throw new PostError("not_found", 404, "Post not found");
}

export function assertRevisionRestorable(post: Post): void {
  if (post.status !== "draft" && post.status !== "published") {
    throw new PostError("version_conflict", 409, "Cannot restore revision for this post status", {
      currentStatus: post.status,
      currentVersion: post.version,
      currentDraftVersion: post.draftVersion,
    });
  }
  if (
    post.draftSnapshotJson !== null &&
    post.draftBaseVersion !== null &&
    post.draftBaseVersion !== post.version
  ) {
    throw new PostError(
      "draft_conflict",
      409,
      "Resolve the current draft conflict before restoring a revision",
      { currentVersion: post.version, currentDraftVersion: post.draftVersion },
    );
  }
}

export function checkWithdrawVersions(
  post: Pick<Post, "version" | "draftVersion">,
  input: WithdrawPostInput,
) {
  if (
    (input.expectedVersion !== undefined && input.expectedVersion !== post.version) ||
    (input.expectedDraftVersion !== undefined && input.expectedDraftVersion !== post.draftVersion)
  ) {
    throw new PostError("conflict", 409, "Post or draft was modified concurrently", {
      currentVersion: post.version,
      currentDraftVersion: post.draftVersion,
    });
  }
}

export function throwPostConcurrencyError(
  latest: Pick<Post, "version" | "draftVersion"> | undefined,
  isVersionMismatch: boolean,
): never {
  throw new PostError(
    isVersionMismatch ? "version_conflict" : "draft_conflict",
    409,
    isVersionMismatch ? "Post was modified concurrently" : "Draft was modified concurrently",
    { currentVersion: latest?.version, currentDraftVersion: latest?.draftVersion },
  );
}

export function assertPostVersions(
  post: Pick<Post, "status" | "version" | "draftVersion">,
  expected: { expectedStatus?: string; expectedVersion?: number; expectedDraftVersion?: number },
  includeStatus = false,
): void {
  const details = includeStatus
    ? {
        currentStatus: post.status,
        currentVersion: post.version,
        currentDraftVersion: post.draftVersion,
      }
    : { currentVersion: post.version, currentDraftVersion: post.draftVersion };
  if (expected.expectedStatus !== undefined && post.status !== expected.expectedStatus) {
    throw new PostError("version_conflict", 409, "Post status changed concurrently", details);
  }
  if (expected.expectedVersion !== undefined && post.version !== expected.expectedVersion) {
    throw new PostError("version_conflict", 409, "Post was modified concurrently", details);
  }
  if (
    expected.expectedDraftVersion !== undefined &&
    post.draftVersion !== expected.expectedDraftVersion
  ) {
    throw new PostError("draft_conflict", 409, "Draft was modified concurrently", details);
  }
}

function resolveDraftSnapshotSlug(
  inputSlug: string | undefined,
  prevSlug: string | undefined,
  postSlug: string,
): string {
  if (inputSlug === undefined) return prevSlug ?? postSlug;
  const trimmed = inputSlug.trim();
  if (!trimmed) return postSlug;
  return parsePostSlug(trimmed);
}

export function parsePostSlug(trimmed: string) {
  const parsed = slugSchema.safeParse(trimmed);
  if (!parsed.success) throw new PostError("invalid_slug", 400, "Invalid slug format");
  return parsed.data;
}

function resolvePublishDate(
  post: Pick<Post, "publishedAt">,
  candidatePublishedAt: string | null | undefined,
  now: Date,
): Date {
  const preservedLiveDate = post.publishedAt && post.publishedAt <= now ? post.publishedAt : null;
  if (candidatePublishedAt === undefined) return post.publishedAt ?? now;
  return candidatePublishedAt ? new Date(candidatePublishedAt) : (preservedLiveDate ?? now);
}

export function resolveIdempotentPostCreate(
  existingKey: IdempotencyRecord,
  existingPost: Post | undefined,
  requestHash: string,
): CreatePostAtomicResult {
  const saved = existingKey.responseJson as {
    postId?: string;
    initialVersion?: number;
    initialDraftVersion?: number;
  } | null;
  const initialVersion = saved?.initialVersion ?? 1;
  const initialDraftVersion = saved?.initialDraftVersion ?? 1;
  const activePost = existingPost && existingPost.status !== "deleted" ? existingPost : null;
  if (existingKey.requestHash !== requestHash) {
    return { kind: "idempotency_mismatch", post: activePost, initialVersion, initialDraftVersion };
  }
  if (!activePost) {
    throw new PostError(
      "idempotency_deleted",
      409,
      "Post created with this idempotency key was already deleted",
    );
  }
  return { kind: "replayed", post: activePost, initialVersion, initialDraftVersion };
}

export function draftProtection(
  post: Post,
  visibility = post.draftSnapshotJson?.visibility ?? post.visibility,
  passwordHash?: string | null,
) {
  const hash =
    passwordHash === undefined
      ? post.draftSnapshotJson
        ? post.draftPasswordHash
        : post.passwordHash
      : passwordHash;
  if (visibility === "private" && hash)
    throw new PostError(
      "invalid_password",
      400,
      "Remove the password before making the post private",
    );
  return { visibility, passwordHash: hash };
}

export function assertTagsExist(ids: string[], existing: string[]) {
  const found = new Set(existing);
  const missingTagIds = ids.filter((id) => !found.has(id));
  if (missingTagIds.length) {
    throw new PostError("stale_tags", 409, "One or more selected tags no longer exist", {
      missingTagIds,
    });
  }
}

export function assertMediaReady(ids: string[], rows: { id: string; status: string }[]) {
  const ready = new Set(rows.filter((row) => row.status === "ready").map((row) => row.id));
  const missingMediaIds = ids.filter((id) => !ready.has(id));
  if (missingMediaIds.length) {
    throw new PostError("stale_media", 409, "One or more referenced media files no longer exist", {
      missingMediaIds,
    });
  }
}

function renderedFields(rendered: RenderedPostPayload) {
  return {
    contentHtml: rendered.html,
    contentText: rendered.text,
    tocJson: rendered.toc,
    rendererVersion: rendered.rendererVersion,
    wordCount: rendered.wordCount,
    readingTimeMinutes: rendered.readingTimeMinutes,
  };
}

export function newPostFields(params: CreatePostAtomicInput, refs: PostRefs, now: Date): NewPost {
  const { input, rendered } = params;
  const fields = {
    ...refs,
    authorId: params.authorId,
    visibility: input.visibility,
    passwordHash: params.passwordHash,
    title: params.title,
    contentJson: params.contentJson,
    pinned: input.pinned,
    allowComments: input.allowComments,
  };
  const publishedAt = input.publishedAt ? new Date(input.publishedAt) : null;
  if (input.status === "published" && rendered) {
    return {
      ...fields,
      ...renderedFields(rendered),
      status: "published",
      excerpt: input.excerpt.trim() || autoExcerpt(rendered.text),
      publishedAt: publishedAt ?? now,
    };
  }
  return {
    ...fields,
    ...measureDocument(params.contentJson),
    status: "draft",
    excerpt: input.excerpt,
    publishedAt,
    draftVersion: 1,
    draftUpdatedAt: now,
  };
}

export function postCreateRecord(
  key: NonNullable<CreatePostAtomicInput["idempotency"]>,
  post: Post,
  now: Date,
) {
  return creationRecord(
    key,
    {
      postId: post.id,
      initialVersion: post.version,
      initialDraftVersion: post.draftVersion,
    },
    now,
  );
}

export function isPinOnlySave(post: Post, input: DraftInput, passwordHash?: string | null) {
  if (post.status !== "published" || passwordHash !== undefined) return false;
  const keys = Object.keys(input).filter(
    (key) => key !== "expectedVersion" && key !== "expectedDraftVersion",
  );
  return keys.length === 1 && keys[0] === "pinned";
}

export function pinPatch(post: Post, pinned: boolean) {
  const { draftSnapshotJson, draftBaseVersion, version } = post;
  return {
    pinned,
    draftSnapshotJson: draftSnapshotJson ? { ...draftSnapshotJson, pinned } : null,
    draftBaseVersion: draftBaseVersion === version ? version + 1 : draftBaseVersion,
    version: version + 1,
  };
}

export function mergeDraftSnapshot(
  post: Post,
  input: DraftInput,
  resolved: Pick<
    DraftSnapshot,
    "coverMediaId" | "categoryId" | "contentJson" | "tagIds" | "visibility"
  >,
): DraftSnapshot {
  const prev = post.draftSnapshotJson;
  const publishedAt = input.publishedAt !== undefined ? input.publishedAt : prev?.publishedAt;
  return {
    ...resolved,
    title: input.title ?? prev?.title ?? post.title,
    slug: resolveDraftSnapshotSlug(input.slug, prev?.slug, post.slug),
    excerpt: input.excerpt ?? prev?.excerpt ?? post.excerpt,
    publishedAt:
      publishedAt === undefined ? (post.publishedAt?.toISOString() ?? null) : publishedAt,
    allowComments: input.allowComments ?? prev?.allowComments ?? post.allowComments,
    pinned: input.pinned ?? prev?.pinned ?? post.pinned,
  };
}

export function draftPatch(
  post: Post,
  input: DraftInput,
  fields: PostRefs & Pick<Post, "contentJson">,
  protection: ReturnType<typeof draftProtection>,
) {
  return {
    ...fields,
    ...protection,
    ...measureDocument(fields.contentJson),
    title: input.title ?? post.title,
    excerpt: input.excerpt ?? post.excerpt,
    allowComments: input.allowComments ?? post.allowComments,
    publishedAt:
      input.publishedAt === undefined
        ? post.publishedAt
        : input.publishedAt
          ? new Date(input.publishedAt)
          : null,
    pinned: input.pinned ?? post.pinned,
  };
}

export function publishPatch(
  post: Post,
  params: PublishPostAtomicInput,
  refs: PostRefs,
  now: Date,
) {
  return {
    ...refs,
    title: params.candidateTitle,
    excerpt: params.candidateExcerptRaw || autoExcerpt(params.rendered.text),
    contentJson: params.candidateDoc,
    ...renderedFields(params.rendered),
    status: "published" as const,
    ...draftProtection(post, params.candidateVisibility, params.candidatePasswordHash),
    allowComments: params.candidateAllowComments,
    pinned: params.candidatePinned,
    publishedAt: resolvePublishDate(post, params.candidatePublishedAt, now),
    ...clearedDraft,
    updatedAt: now,
  };
}

export function withdrawSlugCandidate(post: Post) {
  const slug = post.draftSnapshotJson?.slug;
  if (!slug?.trim()) return;
  const parsed = slugSchema.safeParse(slug);
  if (parsed.success && parsed.data !== post.slug) return parsed.data;
}

export function withdrawPatch(
  post: Post,
  candidateSlug: string | undefined,
  slugOwner: Post | undefined,
  now: Date,
) {
  const snap = post.draftSnapshotJson;
  const contentJson = snap?.contentJson ?? post.contentJson;
  return {
    slug: slugOwner && slugOwner.id !== post.id ? post.slug : (candidateSlug ?? post.slug),
    status: "draft" as const,
    pinned: false,
    publishedAt: null,
    title: snap?.title ?? post.title,
    excerpt: snap?.excerpt ?? post.excerpt,
    ...draftProtection(post),
    allowComments: snap?.allowComments ?? post.allowComments,
    contentJson,
    ...measureDocument(contentJson),
    ...clearedDraft,
    updatedAt: now,
  };
}
