import { and, eq, gt, inArray, isNull, lte, min, ne, notInArray, or } from "drizzle-orm";
import { extractMomentMediaIds } from "../../../../../shared/editor/markdown/moment-media";
import { extractReferencedMediaIds } from "../../../../../shared/editor/schema";
import type { TiptapDoc } from "../../../../../shared/schema";
import { PostError } from "../../../errors";
import { extractContentMediaIds, slugifyTaxonomy } from "../../repositories/helpers";
import type { IdempotencyRecord, Post, Settings, Tag } from "../../repositories/types";
import type { PenriaDatabase } from "../client";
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

export type SqliteExecutor =
  | PenriaDatabase
  | Parameters<Parameters<PenriaDatabase["transaction"]>[0]>[0];

export type RunSqliteTx = <T>(fn: (tx: SqliteExecutor) => T, mode?: "deferred" | "immediate") => T;

// Synchronous SQLite transaction helper: node:sqlite rejects async callbacks inside db.transaction().
export function createRunSqliteTx(db: PenriaDatabase): RunSqliteTx {
  return <T>(fn: (tx: SqliteExecutor) => T, mode: "deferred" | "immediate" = "deferred"): T => {
    let result!: T;
    db.transaction(
      (tx) => {
        result = fn(tx);
      },
      { behavior: mode },
    );
    return result;
  };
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

export function findPostByIdTx(tx: SqliteExecutor, id: string): Post | undefined {
  return tx.select().from(posts).where(eq(posts.id, id)).get();
}

export function findPostBySlugTx(tx: SqliteExecutor, slug: string): Post | undefined {
  return tx.select().from(posts).where(eq(posts.slug, slug)).get();
}

export function findNextScheduledTx(tx: SqliteExecutor, now: Date): Date | null {
  const row = tx
    .select({ next: min(posts.publishedAt) })
    .from(posts)
    .where(and(eq(posts.status, "published"), gt(posts.publishedAt, now)))
    .get();
  return row?.next ?? null;
}

export function getAllSettingsTx(tx: SqliteExecutor): Settings {
  return Object.fromEntries(
    tx
      .select()
      .from(siteSettings)
      .all()
      .filter((r) => !r.key.startsWith("__"))
      .map((r) => [r.key, r.valueJson]),
  );
}

export function writeSettingsTx(tx: SqliteExecutor, values: Settings): void {
  for (const [key, valueJson] of Object.entries(values)) {
    tx.insert(siteSettings)
      .values({ key, valueJson })
      .onConflictDoUpdate({ target: siteSettings.key, set: { valueJson, updatedAt: new Date() } })
      .run();
  }
}

export function assertInlineMediaValidTx(
  tx: SqliteExecutor,
  doc: TiptapDoc | string,
  baseOrigin?: string,
): void {
  const referenced = extractContentMediaIds(doc, baseOrigin);
  if (!referenced.length) return;
  const rows = tx
    .select({ id: media.id, status: media.status })
    .from(media)
    .where(inArray(media.id, referenced))
    .all();
  const readySet = new Set(rows.filter((r) => r.status === "ready").map((r) => r.id));
  const missingMediaIds = referenced.filter((mediaId) => !readySet.has(mediaId));
  if (missingMediaIds.length > 0) {
    throw new PostError("stale_media", 409, "One or more referenced media files no longer exist", {
      missingMediaIds,
    });
  }
}

export function findExistingTagIdsTx(tx: SqliteExecutor, ids: readonly string[]): string[] {
  if (!ids.length) return [];
  const unique = [...new Set(ids)];
  return tx
    .select({ id: tags.id })
    .from(tags)
    .where(inArray(tags.id, unique))
    .all()
    .map((row) => row.id);
}

export function ensureTagsTx(tx: SqliteExecutor, names: readonly string[]): Tag[] {
  return Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)), (name) => {
    const slug = slugifyTaxonomy(name);
    return (
      tx.insert(tags).values({ name, slug }).onConflictDoNothing().returning().get() ??
      tx.select().from(tags).where(eq(tags.slug, slug)).get()!
    );
  });
}

export function getPostTagIdsTx(tx: SqliteExecutor, postId: string): string[] {
  return tx
    .select({ tagId: postTags.tagId })
    .from(postTags)
    .where(eq(postTags.postId, postId))
    .all()
    .map((r) => r.tagId);
}

export function setPostTagsTx(tx: SqliteExecutor, postId: string, tagIds: readonly string[]): void {
  tx.delete(postTags).where(eq(postTags.postId, postId)).run();
  if (tagIds.length) {
    tx.insert(postTags)
      .values([...new Set(tagIds)].map((tagId) => ({ postId, tagId })))
      .run();
  }
}

function setPublicMediaIdsTx(tx: SqliteExecutor, publicIds: readonly string[]): void {
  if (!publicIds.length) {
    tx.update(media).set({ visibility: "private" }).where(eq(media.visibility, "public")).run();
    return;
  }
  tx.update(media)
    .set({ visibility: "public" })
    .where(and(inArray(media.id, [...publicIds]), eq(media.visibility, "private")))
    .run();
  tx.update(media)
    .set({ visibility: "private" })
    .where(and(notInArray(media.id, [...publicIds]), eq(media.visibility, "public")))
    .run();
}

export function collectOtherMediaTx(
  tx: SqliteExecutor,
  publicOnly: boolean,
  baseOrigin?: string,
): Set<string> {
  const ids = new Set<string>();
  const pageRows = tx
    .select({ doc: pages.contentJson })
    .from(pages)
    .where(publicOnly ? eq(pages.status, "published") : undefined)
    .all();
  for (const row of pageRows) {
    for (const id of extractReferencedMediaIds(row.doc, baseOrigin)) ids.add(id);
  }
  const notes = tx
    .select({ md: moments.contentMd })
    .from(moments)
    .where(publicOnly ? eq(moments.visibility, "public") : undefined)
    .all();
  for (const row of notes) {
    for (const id of extractMomentMediaIds(row.md, baseOrigin)) ids.add(id);
  }
  return ids;
}

export function reconcileMediaVisibilityTx(
  tx: SqliteExecutor,
  now: Date,
  baseOrigin?: string,
): void {
  const publicMediaIds = collectOtherMediaTx(tx, true, baseOrigin);
  for (const post of tx
    .select({ coverMediaId: posts.coverMediaId, contentJson: posts.contentJson })
    .from(posts)
    .where(and(live(now), ne(posts.visibility, "private"), isNull(posts.passwordHash)))
    .all()) {
    if (post.coverMediaId) publicMediaIds.add(post.coverMediaId);
    for (const id of extractReferencedMediaIds(post.contentJson, baseOrigin)) {
      publicMediaIds.add(id);
    }
  }
  setPublicMediaIdsTx(tx, [...publicMediaIds]);
}

export function getIdempotencyTx(
  tx: SqliteExecutor,
  scopeKey: string,
  now: Date,
): IdempotencyRecord | undefined {
  return tx
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.scopeKey, scopeKey), gt(idempotencyKeys.expiresAt, now)))
    .get();
}

export function setIdempotencyTx(tx: SqliteExecutor, record: IdempotencyRecord): void {
  tx.insert(idempotencyKeys)
    .values(record)
    .onConflictDoUpdate({
      target: idempotencyKeys.scopeKey,
      set: {
        requestHash: record.requestHash,
        statusCode: record.statusCode,
        responseJson: record.responseJson,
        expiresAt: record.expiresAt,
      },
    })
    .run();
}
