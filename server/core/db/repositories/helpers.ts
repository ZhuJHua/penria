import { randomBytes } from "node:crypto";
import { extractMomentMediaIds } from "../../../../shared/editor/markdown/moment-media";
import {
  countTextWords,
  extractReferencedMediaIds,
  plainText,
} from "../../../../shared/editor/schema";
import type { SiteSettings, TiptapDoc, UpdateCategoryInput } from "../../../../shared/schema";
import { CommentError, TaxonomyError } from "../../errors";
import { resolveAccess } from "../../services/post-access";
import type {
  Category,
  CategoryTreeNode,
  CategoryWithCount,
  Comment,
  CreateCommentAtomicInput,
  IdempotencyRecord,
  PageRow,
  Post,
  PostNeighbor,
} from "./types";

export const POST_SLUG_SEQ_KEY = "__post_slug_seq";
const MAX_CATEGORY_DEPTH = 3;

const SHORT_ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const SHORT_ID_LENGTH = 8;

export function generateShortId(): string {
  // Rejection sampling over multiples of 31 (248) keeps distribution uniform without modulo bias.
  let result = "";
  while (result.length < SHORT_ID_LENGTH) {
    for (const byte of randomBytes(16)) {
      if (byte < 248) {
        result += SHORT_ID_ALPHABET[byte % SHORT_ID_ALPHABET.length];
        if (result.length === SHORT_ID_LENGTH) break;
      }
    }
  }
  return result;
}

export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, "\\$&");
}

export function splitSearchTerms(search: string | undefined): string[] {
  return search ? search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean) : [];
}

export function slugifyTaxonomy(name: string): string {
  const normalized = name
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}_]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/-+$/g, "");
  return normalized || "item";
}

const graphemeSegmenter = new Intl.Segmenter("zh", { granularity: "grapheme" });

export function graphemeSlice(text: string, startCodeUnit: number, endCodeUnit: number): string {
  let start = 0;
  let end = text.length;
  for (const { index, segment } of graphemeSegmenter.segment(text)) {
    if (index <= startCodeUnit) start = index;
    const next = index + segment.length;
    if (next <= endCodeUnit) end = next;
    else break;
  }
  return end > start ? text.slice(start, end) : "";
}

export function autoExcerpt(text: string, maxLength = 160): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const segments = Array.from(graphemeSegmenter.segment(clean), (s) => s.segment);
  if (segments.length <= maxLength) return clean;
  return `${segments
    .slice(0, maxLength - 1)
    .join("")
    .trimEnd()}…`;
}

function countWords(text: string): { wordCount: number; readingTimeMinutes: number } {
  const wordCount = countTextWords(text);
  return { wordCount, readingTimeMinutes: Math.max(1, Math.ceil(wordCount / 250)) };
}

export function measureDocument(contentJson: TiptapDoc) {
  return countWords(plainText(contentJson));
}

export function extractContentMediaIds(doc: TiptapDoc | string, baseOrigin?: string): string[] {
  return [
    ...(typeof doc === "string"
      ? extractMomentMediaIds(doc, baseOrigin)
      : extractReferencedMediaIds(doc, baseOrigin)),
  ];
}

export function isMediaReferencedByPost(
  post: Pick<Post, "coverMediaId" | "contentJson" | "draftSnapshotJson">,
  mediaId: string,
  baseOrigin?: string,
): boolean {
  return (
    post.coverMediaId === mediaId ||
    post.draftSnapshotJson?.coverMediaId === mediaId ||
    extractReferencedMediaIds(post.contentJson, baseOrigin).has(mediaId) ||
    (post.draftSnapshotJson !== null &&
      extractReferencedMediaIds(post.draftSnapshotJson.contentJson, baseOrigin).has(mediaId))
  );
}

export function resolvePostNeighbors(
  chronological: readonly PostNeighbor[],
  postId: string,
): { prev: PostNeighbor | null; next: PostNeighbor | null } {
  const index = chronological.findIndex((item) => item.id === postId);
  if (index === -1) return { prev: null, next: null };
  return {
    prev: chronological[index + 1] ?? null,
    next: chronological[index - 1] ?? null,
  };
}

export function creationRecord(
  key: { scopeKey: string; requestHash: string },
  responseJson: unknown,
  now: Date,
): IdempotencyRecord {
  return {
    scopeKey: key.scopeKey,
    requestHash: key.requestHash,
    statusCode: 201,
    responseJson,
    expiresAt: new Date(now.getTime() + 86_400_000),
  };
}

export function replayCommentId(record: IdempotencyRecord, requestHash: string) {
  if (record.requestHash !== requestHash) {
    throw new CommentError(
      "comment_idempotency_mismatch",
      409,
      "Submission payload differs for existing submission ID",
    );
  }
  return (record.responseJson as { commentId?: string } | null)?.commentId;
}

export function assertReplayableComment(
  comment: Comment | undefined,
  column: "postId" | "pageId",
  targetId: string,
): asserts comment is Comment {
  if (
    !comment ||
    comment[column] !== targetId ||
    comment.status === "deleted" ||
    comment.status === "spam"
  ) {
    throw new CommentError(
      "comment_already_processed",
      409,
      "This comment submission was already processed",
    );
  }
}

export function initialCommentStatus(
  params: CreateCommentAtomicInput,
  cfg: SiteSettings["comments"],
): "approved" | "pending" | undefined {
  if (params.adminUser) return "approved";
  if (validateCommentSubmissionPolicy(params, cfg) || cfg.moderation === "all") return "pending";
  if (cfg.moderation === "none") return "approved";
  // First-time moderation needs the visitor's approval history.
  return undefined;
}

export function commentAuthorFields(params: CreateCommentAtomicInput) {
  const { adminUser, data } = params;
  return {
    userId: adminUser?.id ?? null,
    isAuthor: Boolean(adminUser),
    authorName: adminUser?.name ?? data.authorName,
    authorEmail: params.authorEmail,
    authorEmailHash: params.authorEmailHash,
    authorUrl: data.authorUrl ?? null,
    visitorTokenHash: adminUser ? null : params.visitorTokenHash,
    ipHash: params.ipHash,
  };
}

export function assertCommentableEntity(
  entity: Post | PageRow | undefined,
  now: Date,
  isAdmin: boolean,
  canReadPost?: CreateCommentAtomicInput["canReadPost"],
): void {
  if (
    entity?.status !== "published" ||
    (entity.publishedAt && entity.publishedAt > now) ||
    ("visibility" in entity &&
      !(
        canReadPost?.(entity) ??
        resolveAccess(entity, { isAdmin }, undefined, now).kind === "readable"
      ))
  ) {
    throw new CommentError("post_not_found", 404, "Comment target not found");
  }
  if (!entity.allowComments) throw new CommentError("comments_closed", 403, "Comments are closed");
}

function validateCommentSubmissionPolicy(
  params: Pick<CreateCommentAtomicInput, "data" | "ipHash" | "linkCount">,
  cfg: SiteSettings["comments"],
): boolean {
  if (params.ipHash && cfg.blockedIpHashes.includes(params.ipHash)) {
    throw new CommentError("ip_blocked", 403, "Submissions from this network are blocked");
  }
  if (cfg.requireEmail && !params.data.authorEmail) {
    throw new CommentError("email_required", 400, "Email address is required");
  }
  const lowerHaystack = `${params.data.authorName}\n${params.data.contentMd}`.toLocaleLowerCase();
  const hitsBlockedWord = cfg.blockedWords.some(
    (word) => word.trim().length > 0 && lowerHaystack.includes(word.trim().toLocaleLowerCase()),
  );
  return hitsBlockedWord || params.linkCount > cfg.maxLinks;
}

export function validateCommentReplyParent(
  parent: Comment | undefined,
  root: Comment | undefined,
  targetId: string,
  column: "postId" | "pageId",
  requestedRootId: string | null | undefined,
  isAdmin: boolean,
): { rootId: string; replyToId: string; replyToAuthorName: string } {
  if (!parent || parent[column] !== targetId || parent.status === "deleted") {
    throw new CommentError("parent_not_found", 404, "Parent comment not found");
  }
  if (!isAdmin && parent.status !== "approved") {
    throw new CommentError("parent_not_found", 404, "Parent comment not found");
  }
  if (parent.rootId && (!root || root[column] !== targetId || root.rootId !== null)) {
    throw new CommentError("parent_not_found", 404, "Root comment not found");
  }
  const expectedRoot = parent.rootId ?? parent.id;
  if (requestedRootId && requestedRootId !== expectedRoot) {
    throw new CommentError("parent_not_found", 400, "Invalid reply parent hierarchy");
  }
  return { rootId: expectedRoot, replyToId: parent.id, replyToAuthorName: parent.authorName };
}

export function mapCommentStatusCounts(
  rows: readonly { status: string; total: number | bigint }[],
): { pending: number; approved: number; spam: number } {
  const counts = { pending: 0, approved: 0, spam: 0 };
  for (const row of rows) {
    if (row.status === "pending" || row.status === "approved" || row.status === "spam") {
      counts[row.status] = Number(row.total);
    }
  }
  return counts;
}

export function validateCategoryParent(
  allCategories: readonly Category[],
  categoryId: string | null,
  parentId: string | null,
): void {
  if (!parentId) return;
  const byId = new Map(allCategories.map((c) => [c.id, c]));
  if (!byId.has(parentId)) {
    throw new TaxonomyError("invalid_parent", 400, "Parent category does not exist");
  }
  if (categoryId && parentId === categoryId) {
    throw new TaxonomyError("category_cycle", 400, "Category cannot be its own parent");
  }

  let parentDepth = 0;
  let cursor: string | null = parentId;
  const seen = new Set<string>();
  while (cursor) {
    if (categoryId && cursor === categoryId) {
      throw new TaxonomyError(
        "category_cycle",
        400,
        "Category cannot be moved under its own descendant",
      );
    }
    if (seen.has(cursor)) break;
    seen.add(cursor);
    parentDepth++;
    cursor = byId.get(cursor)?.parentId ?? null;
  }

  let subtreeHeight = 0;
  if (categoryId) {
    const childrenByParent = new Map<string, string[]>();
    for (const cat of allCategories) {
      if (!cat.parentId) continue;
      const list = childrenByParent.get(cat.parentId) ?? [];
      list.push(cat.id);
      childrenByParent.set(cat.parentId, list);
    }
    const visited = new Set<string>([categoryId]);
    const stack: [string, number][] = [[categoryId, 0]];
    while (stack.length > 0) {
      const [id, level] = stack.pop()!;
      if (level > subtreeHeight) subtreeHeight = level;
      for (const childId of childrenByParent.get(id) ?? []) {
        if (visited.has(childId)) continue;
        visited.add(childId);
        stack.push([childId, level + 1]);
      }
    }
  }

  if (parentDepth + 1 + subtreeHeight > MAX_CATEGORY_DEPTH) {
    throw new TaxonomyError(
      "category_max_depth",
      400,
      `Categories can be nested at most ${MAX_CATEGORY_DEPTH} levels deep`,
    );
  }
}

export function newCategorySlug(all: Category[], name: string, slug?: string) {
  const target = slug ?? slugifyTaxonomy(name);
  if (all.some((cat) => cat.slug === target)) {
    throw new TaxonomyError("category_exists", 409, "Category already exists");
  }
  return target;
}

export function categoryPatch(all: Category[], id: string, input: UpdateCategoryInput) {
  const current = all.find((cat) => cat.id === id);
  if (!current) return;
  if (input.parentId !== undefined) validateCategoryParent(all, id, input.parentId);
  const slug = input.slug ?? current.slug;
  if (slug !== current.slug && all.some((cat) => cat.slug === slug)) {
    throw new TaxonomyError("category_exists", 409, "Category slug already exists");
  }
  return {
    name: input.name ?? current.name,
    slug,
    parentId: input.parentId === undefined ? current.parentId : input.parentId,
    description: input.description ?? current.description,
    sortOrder: input.sortOrder ?? current.sortOrder,
  };
}

export function collectCategorySubtreeIds(
  allCategories: readonly Category[],
  rootId: string,
): string[] {
  const childrenByParent = new Map<string, string[]>();
  for (const cat of allCategories) {
    if (!cat.parentId) continue;
    const list = childrenByParent.get(cat.parentId) ?? [];
    list.push(cat.id);
    childrenByParent.set(cat.parentId, list);
  }
  const result: string[] = [];
  const seen = new Set<string>([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    result.push(current);
    for (const childId of childrenByParent.get(current) ?? []) {
      if (seen.has(childId)) continue;
      seen.add(childId);
      queue.push(childId);
    }
  }
  return result;
}

export function collectCategoryAncestors(
  allCategories: readonly Category[],
  categoryId: string,
): Category[] {
  const byId = new Map(allCategories.map((c) => [c.id, c]));
  const ancestors: Category[] = [];
  const seen = new Set<string>([categoryId]);
  let cursor = byId.get(categoryId)?.parentId ?? null;
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const parent = byId.get(cursor);
    if (!parent) break;
    ancestors.unshift(parent);
    cursor = parent.parentId;
  }
  return ancestors;
}

function compareCategories(a: Category, b: Category): number {
  return a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.name.localeCompare(b.name);
}

export function enrichCategoryTree(
  allCategories: readonly Category[],
  directCounts: ReadonlyMap<string, number>,
): CategoryWithCount[] {
  const sorted = [...allCategories].sort(compareCategories);
  const byId = new Map(sorted.map((c) => [c.id, c]));
  const childrenByParent = new Map<string, Category[]>();
  const roots: Category[] = [];

  for (const cat of sorted) {
    if (cat.parentId && byId.has(cat.parentId) && cat.parentId !== cat.id) {
      const list = childrenByParent.get(cat.parentId) ?? [];
      list.push(cat);
      childrenByParent.set(cat.parentId, list);
    } else {
      roots.push(cat);
    }
  }

  const visited = new Set<string>();
  const flat: CategoryWithCount[] = [];

  const visit = (cat: Category, depth: number): number => {
    visited.add(cat.id);
    const direct = directCounts.get(cat.id) ?? 0;
    const item = {
      ...cat,
      postCount: direct,
      directPostCount: direct,
      totalPostCount: direct,
      depth,
    };
    flat.push(item);
    for (const child of childrenByParent.get(cat.id) ?? []) {
      if (!visited.has(child.id)) item.totalPostCount += visit(child, depth + 1);
    }
    return item.totalPostCount;
  };

  for (const root of roots) visit(root, 1);
  // Include disconnected cycles in legacy databases.
  for (const cat of sorted) {
    if (!visited.has(cat.id)) visit(cat, 1);
  }
  return flat;
}

export function buildCategoryTree(categories: readonly CategoryWithCount[]): CategoryTreeNode[] {
  const byId = new Map<string, CategoryTreeNode>(
    categories.map((cat) => [cat.id, { ...cat, children: [] }]),
  );
  const roots: CategoryTreeNode[] = [];
  for (const cat of categories) {
    const node = byId.get(cat.id)!;
    if (cat.parentId && byId.has(cat.parentId) && cat.parentId !== cat.id) {
      byId.get(cat.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}
