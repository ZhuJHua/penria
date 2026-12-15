import type { PublicCommentItem } from "#shared/lib/reader-types";

const LOCK_NAME = "penria:visitor-bootstrap";
const LEASE_KEY = "penria:visitor-bootstrap:lease";
const CHANNEL_NAME = "penria:visitor-bootstrap";
const LOCK_TIMEOUT_MS = 8000;
function randomId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function withVisitorLock<T>(task: () => Promise<T>): Promise<T | null> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LOCK_TIMEOUT_MS);
    let acquired = false;
    try {
      return await navigator.locks.request(
        LOCK_NAME,
        { mode: "exclusive", signal: controller.signal },
        () => {
          acquired = true;
          clearTimeout(timer);
          return task();
        },
      );
    } catch (error) {
      clearTimeout(timer);
      if (acquired) throw error;
      if (controller.signal.aborted) return null;
      // Fall through to localStorage lease only if Web Locks itself is unavailable in this context.
    }
  }

  // Plain-HTTP fallback when navigator.locks is unavailable: best-effort localStorage lease.
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return task();
  }

  const owner = randomId();
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  let acquired = false;
  let storageAvailable = true;

  const tryAcquire = (): number => {
    const now = Date.now();
    try {
      const raw = window.localStorage.getItem(LEASE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { owner?: string; expiresAt?: number };
        if (
          parsed.owner !== owner &&
          typeof parsed.expiresAt === "number" &&
          parsed.expiresAt > now
        ) {
          return parsed.expiresAt - now;
        }
      }
      window.localStorage.setItem(
        LEASE_KEY,
        JSON.stringify({ owner, expiresAt: now + LOCK_TIMEOUT_MS }),
      );
      const confirm = window.localStorage.getItem(LEASE_KEY);
      if (confirm && JSON.parse(confirm)?.owner === owner) {
        acquired = true;
        return 0;
      }
    } catch {
      storageAvailable = false;
      return 0;
    }
    return 120;
  };

  let waitMs = tryAcquire();
  while (!acquired && storageAvailable && waitMs > 0 && Date.now() < deadline) {
    const remaining = Math.min(waitMs, Math.max(0, deadline - Date.now()));
    if (remaining <= 0) break;
    await new Promise<void>((resolve) => {
      let done = false;
      let channel: BroadcastChannel | null = null;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        window.removeEventListener("storage", onStorage);
        channel?.close();
        resolve();
      };
      const onStorage = (event: StorageEvent) => {
        if (event.key === LEASE_KEY) finish();
      };
      const timer = setTimeout(finish, remaining);
      window.addEventListener("storage", onStorage);
      if (typeof BroadcastChannel !== "undefined") {
        try {
          channel = new BroadcastChannel(CHANNEL_NAME);
          channel.onmessage = finish;
        } catch {
          channel = null;
        }
      }
    });
    waitMs = tryAcquire();
  }

  if (storageAvailable && !acquired) return null;

  try {
    return await task();
  } finally {
    if (acquired) {
      try {
        const raw = window.localStorage.getItem(LEASE_KEY);
        if (raw && JSON.parse(raw)?.owner === owner) {
          window.localStorage.removeItem(LEASE_KEY);
        }
      } catch {}
      if (typeof BroadcastChannel !== "undefined") {
        try {
          const channel = new BroadcastChannel(CHANNEL_NAME);
          channel.postMessage("released");
          channel.close();
        } catch {}
      }
    }
  }
}

// Either the article script or the hydrated island can start first.
const VIEW_COALESCE_MS = 60 * 60 * 1000;
const views = new Map<string, { promise: Promise<void>; expiresAt: number }>();
export function recordArticleView(postId: string) {
  const now = Date.now();
  const existing = views.get(postId);
  if (existing && existing.expiresAt > now) return existing.promise;
  let recorded = false;
  const promise = withVisitorLock(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LOCK_TIMEOUT_MS);
    try {
      const res = await fetch(`/api/posts/${encodeURIComponent(postId)}/view`, {
        method: "POST",
        keepalive: true,
        signal: controller.signal,
      });
      recorded = res.ok;
    } catch {
      // View recording is best-effort and must never block engagement bootstrap.
    } finally {
      clearTimeout(timer);
    }
  }).then(
    () => {
      if (!recorded && views.get(postId)?.promise === promise) views.delete(postId);
    },
    () => {
      if (views.get(postId)?.promise === promise) views.delete(postId);
    },
  );
  views.set(postId, { promise, expiresAt: now + VIEW_COALESCE_MS });
  return promise;
}

export interface MinePayload {
  comments?: PublicCommentItem[];
  liked?: boolean;
  formToken?: string | null;
  turnstileSiteKey?: string | null;
}

export async function fetchVisitor(
  requestedId: string,
  targetKind: "post" | "page",
): Promise<MinePayload | null> {
  if (targetKind === "post") await recordArticleView(requestedId);
  return withVisitorLock(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LOCK_TIMEOUT_MS);
    try {
      const res = await fetch(
        `/api/${targetKind}s/${encodeURIComponent(requestedId)}/comments/mine`,
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
          headers: { Accept: "application/json" },
        },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  });
}
