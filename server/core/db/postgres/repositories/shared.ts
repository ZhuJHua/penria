import { and, eq, gt, inArray, isNull, lte, min, ne, notInArray, or, sql } from "drizzle-orm";
import { extractMomentMediaIds } from "../../../../../shared/editor/markdown/moment-media";
import { extractReferencedMediaIds } from "../../../../../shared/editor/schema";
import type { TiptapDoc } from "../../../../../shared/schema";
import { PostError } from "../../../errors";
import { extractContentMediaIds, slugifyTaxonomy } from "../../repositories/helpers";
import type { IdempotencyRecord, Post, Settings, Tag } from "../../repositories/types";
import type { PenriaPostgresDatabase } from "../client";
import {
  idempotencyKeys,
  media,
  moments,
  pages,
  posts,
  postTags,
  siteSettings,
  tags,
} from "../schema";

export type PgExecutor =
  | PenriaPostgresDatabase
  | Parameters<Parameters<PenriaPostgresDatabase["transaction"]>[0]>[0];

// Always acquire advisory locks in ascending ID order to avoid deadlocks.
export const LOCK_POST_SEQ = 7015201;
export const LOCK_MEDIA_VISIBILITY = 7015202;
export const LOCK_ADMIN_CLAIM = 7015203;
export const LOCK_TAXONOMY = 7015204;
export const LOCK_SETTINGS = 7015205;

export function isPgUniqueViolation(error: unknown, constraintHint?: string): boolean {
  const err = error as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  const code = err?.code ?? err?.cause?.code;
  if (code !== "23505") return false;
  if (!constraintHint) return true;
  const constraint = err?.constraint ?? err?.cause?.constraint ?? "";
  return constraint.includes(constraintHint);
}

export function mapSlugError(error: unknown): never {
  if (isPgUniqueViolation(error, "slug")) {
    throw new PostError("slug_conflict", 409, "Slug already in use");
  }
  throw error;
}

export function live(now = new Date()) {
  return and(
    eq(posts.status, "published"),
    or(isNull(posts.publishedAt), lte(posts.publishedAt, now)),
  );
}

export function discoverable(now = new Date()) {
  return and(live(now), eq(posts.visibility, "public"));
}

export function indexable(now = new Date()) {
  return and(discoverable(now), isNull(posts.passwordHash));
}

export async function findPostByIdTx(tx: PgExecutor, id: string): Promise<Post | undefined> {
  const [row] = await tx.select().from(posts).where(eq(posts.id, id)).limit(1);
  return row;
}

export async function findPostBySlugTx(tx: PgExecutor, slug: string): Promise<Post | undefined> {
  const [row] = await tx.select().from(posts).where(eq(posts.slug, slug)).limit(1);
  return row;
}

export async function findNextScheduledTx(tx: PgExecutor, now: Date): Promise<Date | null> {
  const [row] = await tx
    .select({ next: min(posts.publishedAt) })
    .from(posts)
    .where(and(eq(posts.status, "published"), gt(posts.publishedAt, now)));
  return row?.next ?? null;
}

export async function getAllSettingsTx(tx: PgExecutor): Promise<Settings> {
  const rows = await tx
    .select()
    .from(siteSettings)
    .where(sql`left(${siteSettings.key}, 2) <> '__'`);
  return Object.fromEntries(rows.map((r) => [r.key, r.valueJson]));
}

export async function writeSettingsTx(tx: PgExecutor, values: Settings): Promise<void> {
  const now = new Date();
  for (const [key, valueJson] of Object.entries(values)) {
    await tx
      .insert(siteSettings)
      .values({ key, valueJson, updatedAt: now })
      .onConflictDoUpdate({ target: siteSettings.key, set: { valueJson, updatedAt: now } });
  }
}

export async function assertInlineMediaValidTx(
  tx: PgExecutor,
  doc: TiptapDoc | string,
  baseOrigin?: string,
): Promise<void> {
  const referenced = extractContentMediaIds(doc, baseOrigin);
  if (!referenced.length) return;
  const rows = await tx
    .select({ id: media.id, status: media.status })
    .from(media)
    .where(inArray(media.id, referenced));
  const readySet = new Set(rows.filter((r) => r.status === "ready").map((r) => r.id));
  const missingMediaIds = referenced.filter((mediaId) => !readySet.has(mediaId));
  if (missingMediaIds.length > 0) {
    throw new PostError("stale_media", 409, "One or more referenced media files no longer exist", {
      missingMediaIds,
    });
  }
}

export async function findExistingTagIdsTx(
  tx: PgExecutor,
  ids: readonly string[],
): Promise<string[]> {
  if (!ids.length) return [];
  const unique = [...new Set(ids)];
  const rows = await tx.select({ id: tags.id }).from(tags).where(inArray(tags.id, unique));
  return rows.map((row) => row.id);
}

export async function ensureTagsTx(tx: PgExecutor, names: readonly string[]): Promise<Tag[]> {
  const uniqueNames = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  const result: Tag[] = [];
  for (const name of uniqueNames) {
    const slug = slugifyTaxonomy(name);
    const [inserted] = await tx
      .insert(tags)
      .values({ name, slug })
      .onConflictDoNothing()
      .returning();
    if (inserted) {
      result.push(inserted);
      continue;
    }
    const [existing] = await tx.select().from(tags).where(eq(tags.slug, slug)).limit(1);
    if (existing) result.push(existing);
  }
  return result;
}

export async function getPostTagIdsTx(tx: PgExecutor, postId: string): Promise<string[]> {
  const rows = await tx
    .select({ tagId: postTags.tagId })
    .from(postTags)
    .where(eq(postTags.postId, postId));
  return rows.map((r) => r.tagId);
}

export async function setPostTagsTx(
  tx: PgExecutor,
  postId: string,
  tagIds: readonly string[],
): Promise<void> {
  await tx.delete(postTags).where(eq(postTags.postId, postId));
  if (tagIds.length) {
    await tx.insert(postTags).values([...new Set(tagIds)].map((tagId) => ({ postId, tagId })));
  }
}

async function setPublicMediaIdsTx(tx: PgExecutor, publicIds: readonly string[]): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
  if (!publicIds.length) {
    await tx.update(media).set({ visibility: "private" }).where(eq(media.visibility, "public"));
    return;
  }
  const uniqueIds = [...new Set(publicIds)];
  await tx
    .update(media)
    .set({ visibility: "public" })
    .where(and(inArray(media.id, uniqueIds), eq(media.visibility, "private")));
  await tx
    .update(media)
    .set({ visibility: "private" })
    .where(and(notInArray(media.id, uniqueIds), eq(media.visibility, "public")));
}

export async function collectOtherMediaTx(
  tx: PgExecutor,
  publicOnly: boolean,
  baseOrigin?: string,
): Promise<Set<string>> {
  const ids = new Set<string>();
  const pageRows = await tx
    .select({ doc: pages.contentJson })
    .from(pages)
    .where(publicOnly ? eq(pages.status, "published") : undefined);
  for (const row of pageRows) {
    for (const id of extractReferencedMediaIds(row.doc, baseOrigin)) ids.add(id);
  }
  const notes = await tx
    .select({ md: moments.contentMd })
    .from(moments)
    .where(publicOnly ? eq(moments.visibility, "public") : undefined);
  for (const row of notes) {
    for (const id of extractMomentMediaIds(row.md, baseOrigin)) ids.add(id);
  }
  return ids;
}

export async function reconcileMediaVisibilityTx(
  tx: PgExecutor,
  now: Date,
  baseOrigin?: string,
): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_MEDIA_VISIBILITY})`);
  const publicMediaIds = await collectOtherMediaTx(tx, true, baseOrigin);
  for (const post of await tx
    .select({ coverMediaId: posts.coverMediaId, contentJson: posts.contentJson })
    .from(posts)
    .where(and(live(now), ne(posts.visibility, "private"), isNull(posts.passwordHash)))) {
    if (post.coverMediaId) publicMediaIds.add(post.coverMediaId);
    for (const id of extractReferencedMediaIds(post.contentJson, baseOrigin)) {
      publicMediaIds.add(id);
    }
  }
  await setPublicMediaIdsTx(tx, [...publicMediaIds]);
}

export async function getIdempotencyTx(
  tx: PgExecutor,
  scopeKey: string,
  now: Date,
): Promise<IdempotencyRecord | undefined> {
  const [row] = await tx
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.scopeKey, scopeKey), gt(idempotencyKeys.expiresAt, now)))
    .limit(1);
  return row;
}

export async function setIdempotencyTx(tx: PgExecutor, record: IdempotencyRecord): Promise<void> {
  await tx
    .insert(idempotencyKeys)
    .values(record)
    .onConflictDoUpdate({
      target: idempotencyKeys.scopeKey,
      set: {
        requestHash: record.requestHash,
        statusCode: record.statusCode,
        responseJson: record.responseJson,
        expiresAt: record.expiresAt,
      },
    });
}
