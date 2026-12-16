import type { PublicPostSummary, PublicSearchResponse } from "../../../../shared/contracts";
import { autoExcerpt, graphemeSlice } from "../../db/repositories/helpers";
import type { PostSearchSummary, PostSummary, Repositories } from "../../db/repositories/types";
import type { SearchProvider } from "../../providers/search/types";
import { isIndexable } from "../post-access";

export interface SyncSearchOptions {
  postId?: string;
  reindex?: boolean;
  now?: Date;
}

export function createSearchSyncQueue(repositories: Repositories, search: SearchProvider) {
  let searchQueue = Promise.resolve();

  return function syncSearch({ postId, reindex = false, now }: SyncSearchOptions = {}) {
    const task = searchQueue.then(async () => {
      if (reindex) {
        await search.reindexAll(() => repositories.posts.listSearchDocuments());
      }
      const events = await repositories.posts.pendingSearch(100, postId);
      if (!events.length) return;
      // The outbox stores IDs only. Re-read the current row even when replaying an older event.
      for (const id of new Set(events.map((event) => event.postId))) {
        const row = await repositories.posts.findById(id);
        // A rebuild can span publication. Never move behind the scheduler's release time.
        const checkedAt = new Date(Math.max(Date.now(), now?.getTime() ?? 0));
        if (row && isIndexable(row, checkedAt)) {
          await search.upsert({
            id,
            title: row.title,
            excerpt: row.excerpt,
            contentText: row.contentText,
          });
        } else {
          await search.remove(id);
        }
      }
      await repositories.posts.finishSearch(events.map((event) => event.id));
    });
    searchQueue = task.catch((error) =>
      console.warn("Search sync failed, queued for retry", error),
    );
    return searchQueue;
  };
}

export interface SearchPublicPostsDeps {
  repositories: Repositories;
  search: SearchProvider;
  reconcileScheduledIfDue: (now?: Date) => Promise<boolean>;
  enrichPublicSummaries: (rows: PostSummary[]) => Promise<PublicPostSummary[]>;
}

export async function searchPublicPosts(
  deps: SearchPublicPostsDeps,
  query: string,
  limit = 20,
): Promise<PublicSearchResponse> {
  const now = new Date();
  await deps.reconcileScheduledIfDue(now);
  if (!query) return { query: "", results: [] };
  // Over-fetch slightly so unpublished/locked IDs filtered below don't truncate results.
  const rankedIds = await deps.search.search(query, Math.min(100, limit * 2));
  if (!rankedIds.length) return { query, results: [] };
  const liveRows = await deps.repositories.posts.findPublishedSummariesByIds(rankedIds, now);
  const liveById = new Map(liveRows.map((row) => [row.id, row]));
  const ordered = rankedIds
    .map((id) => liveById.get(id))
    .filter((row): row is PostSearchSummary => Boolean(row))
    .slice(0, limit);
  if (!ordered.length) return { query, results: [] };
  const summaries = await deps.enrichPublicSummaries(ordered);
  const terms = [...new Set(query.toLocaleLowerCase().split(/\s+/).filter(Boolean))].slice(0, 16);
  return {
    query,
    results: summaries.map((summary, i) => ({
      ...summary,
      snippet: buildSnippet(ordered[i]!.excerpt, ordered[i]!.contentText, terms),
    })),
  };
}

function buildSnippet(excerpt: string, contentText: string, terms: string[]): string {
  for (const source of [excerpt, contentText]) {
    if (!source) continue;
    const lower = source.toLocaleLowerCase();
    let best = Number.POSITIVE_INFINITY;
    for (const term of terms) {
      const idx = lower.indexOf(term);
      if (idx !== -1 && idx < best) best = idx;
    }
    if (Number.isFinite(best)) {
      const start = Math.max(0, best - 32);
      const end = Math.min(source.length, start + 140);
      const excerptSlice = graphemeSlice(source, start, end).trim();
      return `${start > 0 ? "…" : ""}${excerptSlice}${end < source.length ? "…" : ""}`;
    }
  }
  return autoExcerpt(excerpt || contentText, 140);
}
