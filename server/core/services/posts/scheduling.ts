import type { Repositories } from "../../db/repositories/types";
import type { ReadCache } from "../../providers/cache/read-cache";

export interface PostScheduleState {
  // undefined = uninitialized; null = no future scheduled posts; number = earliest future publishedAt ms
  nextScheduledAt: number | null | undefined;
}

export function createPostScheduleState(initialScheduledBaseline?: Date): PostScheduleState {
  return {
    nextScheduledAt: initialScheduledBaseline ? initialScheduledBaseline.getTime() : undefined,
  };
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
  readCache: ReadCache;
  syncSearch: (options?: { postId?: string; reindex?: boolean; now?: Date }) => Promise<void>;
}

// Zero DB queries when no scheduled post is due; activates media & search as soon as publishedAt passes.
export async function reconcileScheduledIfDue(
  deps: ScheduleReconcileDeps,
  state: PostScheduleState,
  now = new Date(),
): Promise<boolean> {
  const next = state.nextScheduledAt;
  if (next === null || (next !== undefined && now.getTime() < next)) return false;

  const { newlyLive, nextScheduledAt } = await deps.repositories.posts.reconcileScheduledAtomic({
    now,
    dueSince: next === undefined ? undefined : new Date(next),
    baseOrigin: deps.baseOrigin,
  });

  state.nextScheduledAt = nextScheduledAt ? nextScheduledAt.getTime() : null;
  deps.readCache.clear();
  if (newlyLive.length) await deps.syncSearch({ now });
  return true;
}
