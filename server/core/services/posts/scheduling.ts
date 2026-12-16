import type { Repositories } from "../../db/repositories/types";
import type { PublicReadCache } from "../../providers/cache/read-cache";

export interface PublishedStats {
  totalPosts: number;
  latestPublishedAt: string | null;
}

export interface PostScheduleState {
  // undefined = uninitialized; null = no future scheduled posts; number = earliest future publishedAt ms
  nextScheduledAt: number | null | undefined;
  publishedStatsCache: PublishedStats | null;
}

export function createPostScheduleState(initialScheduledBaseline?: Date): PostScheduleState {
  return {
    nextScheduledAt: initialScheduledBaseline ? initialScheduledBaseline.getTime() : undefined,
    publishedStatsCache: null,
  };
}

export function resolvePostCacheTtlMs(state: PostScheduleState): number {
  if (typeof state.nextScheduledAt === "number") {
    const remaining = state.nextScheduledAt - Date.now();
    return remaining > 0 ? Math.min(300_000, Math.max(1_000, remaining)) : 0;
  }
  return 300_000;
}

export function updateNextScheduled(
  state: PostScheduleState,
  next: Date | null,
  nowMs: number,
): void {
  // Keep any already-due reconciliation window intact until reconcileScheduledIfDue flushes it.
  if (typeof state.nextScheduledAt === "number" && state.nextScheduledAt <= nowMs) {
    return;
  }
  state.nextScheduledAt = next ? next.getTime() : null;
}

export interface ScheduleReconcileDeps {
  repositories: Repositories;
  baseOrigin?: string;
  readCache: PublicReadCache;
  syncSearch: (options?: { postId?: string; reindex?: boolean; now?: Date }) => Promise<void>;
}

// Zero DB queries when no scheduled post is due; activates media & search as soon as publishedAt passes.
export async function reconcileScheduledIfDue(
  deps: ScheduleReconcileDeps,
  state: PostScheduleState,
  now = new Date(),
): Promise<boolean> {
  const nowMs = now.getTime();
  if (state.nextScheduledAt === undefined) {
    const { nextScheduledAt } = await deps.repositories.posts.reconcileScheduledAtomic({
      now,
      baseOrigin: deps.baseOrigin,
    });
    state.nextScheduledAt = nextScheduledAt ? nextScheduledAt.getTime() : null;
    state.publishedStatsCache = null;
    return true;
  }
  if (state.nextScheduledAt === null || nowMs < state.nextScheduledAt) {
    return false;
  }

  const dueSince = new Date(state.nextScheduledAt);
  const { newlyLive, nextScheduledAt } = await deps.repositories.posts.reconcileScheduledAtomic({
    now,
    dueSince,
    baseOrigin: deps.baseOrigin,
  });

  state.nextScheduledAt = nextScheduledAt ? nextScheduledAt.getTime() : null;
  state.publishedStatsCache = null;
  await deps.readCache.invalidate("posts", "taxonomy");
  if (newlyLive.length) await deps.syncSearch({ now });
  return true;
}
