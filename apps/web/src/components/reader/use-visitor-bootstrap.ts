import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicCommentItem } from "./types";

const LOCK_NAME = "penria:visitor-bootstrap";
const LEASE_KEY = "penria:visitor-bootstrap:lease";
const CHANNEL_NAME = "penria:visitor-bootstrap";
const LOCK_TIMEOUT_MS = 8000;
const TOKEN_REFRESH_AGE_MS = 5 * 60 * 60 * 1000;

interface MinePayload {
  comments?: PublicCommentItem[];
  liked?: boolean;
  formToken?: string | null;
  turnstileSiteKey?: string | null;
}

export interface VisitorBootstrapState {
  ready: boolean;
  settled: boolean;
  failed: boolean;
  liked: boolean;
  myPending: PublicCommentItem[];
  formToken: string | null;
  turnstileSiteKey: string | null;
  waitForBootstrap: () => Promise<MinePayload | null>;
  refresh: () => Promise<MinePayload | null>;
  setLikedState: (liked: boolean) => void;
  appendPendingComment: (comment: PublicCommentItem) => void;
}

function randomId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function withVisitorLock<T>(task: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), LOCK_TIMEOUT_MS);
    try {
      return await navigator.locks.request(
        LOCK_NAME,
        { mode: "exclusive", signal: controller.signal },
        () => {
          window.clearTimeout(timer);
          return task();
        },
      );
    } catch {
      window.clearTimeout(timer);
      return task();
    }
  }

  // Plain-HTTP fallback when navigator.locks is unavailable: best-effort localStorage lease.
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return task();
  }

  const owner = randomId();
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  let acquired = false;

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
      return 0;
    }
    return 120;
  };

  let waitMs = tryAcquire();
  while (!acquired && waitMs > 0 && Date.now() < deadline) {
    const remaining = Math.min(waitMs, Math.max(0, deadline - Date.now()));
    if (remaining <= 0) break;
    await new Promise<void>((resolve) => {
      let done = false;
      let channel: BroadcastChannel | null = null;
      const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        window.removeEventListener("storage", onStorage);
        channel?.close();
        resolve();
      };
      const onStorage = (event: StorageEvent) => {
        if (event.key === LEASE_KEY) finish();
      };
      const timer = window.setTimeout(finish, remaining);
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

export function useVisitorBootstrap(
  targetId: string,
  targetKind: "post" | "page",
): VisitorBootstrapState {
  const [ready, setReady] = useState(false);
  const [settled, setSettled] = useState(false);
  const [failed, setFailed] = useState(false);
  const [liked, setLiked] = useState(false);
  const [myPending, setMyPending] = useState<PublicCommentItem[]>([]);
  const [formToken, setFormToken] = useState<string | null>(null);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);

  const activeTargetIdRef = useRef(targetId);
  const seqRef = useRef(0);
  const inFlightRef = useRef<Promise<MinePayload | null> | null>(null);
  const lastFetchedAtRef = useRef(0);

  const fetchMine = useCallback(async (): Promise<MinePayload | null> => {
    const requestedId = targetId;
    const mySeq = ++seqRef.current;

    const run = withVisitorLock(async (): Promise<MinePayload | null> => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), LOCK_TIMEOUT_MS);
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
        return (await res.json()) as MinePayload;
      } catch {
        return null;
      } finally {
        window.clearTimeout(timer);
      }
    });

    inFlightRef.current = run;
    const payload = await run;

    if (activeTargetIdRef.current !== requestedId || seqRef.current !== mySeq) {
      return null;
    }
    inFlightRef.current = null;

    if (payload) {
      lastFetchedAtRef.current = Date.now();
      setMyPending(Array.isArray(payload.comments) ? payload.comments : []);
      setLiked(Boolean(payload.liked));
      setFormToken(typeof payload.formToken === "string" ? payload.formToken : null);
      setTurnstileSiteKey(
        typeof payload.turnstileSiteKey === "string" && payload.turnstileSiteKey
          ? payload.turnstileSiteKey
          : null,
      );
      setReady(true);
      setFailed(false);
    } else {
      setFailed(true);
    }
    setSettled(true);
    return payload;
  }, [targetId, targetKind]);

  useEffect(() => {
    activeTargetIdRef.current = targetId;
    setReady(false);
    setSettled(false);
    setFailed(false);
    setLiked(false);
    setMyPending([]);
    setFormToken(null);
    setTurnstileSiteKey(null);
    lastFetchedAtRef.current = 0;

    void fetchMine();

    const onVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        lastFetchedAtRef.current > 0 &&
        Date.now() - lastFetchedAtRef.current > TOKEN_REFRESH_AGE_MS
      ) {
        void fetchMine();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [targetId, fetchMine]);

  const waitForBootstrap = useCallback(async () => {
    if (inFlightRef.current) return inFlightRef.current;
    if (ready) {
      return {
        comments: myPending,
        liked,
        formToken,
        turnstileSiteKey,
      };
    }
    return fetchMine();
  }, [ready, myPending, liked, formToken, turnstileSiteKey, fetchMine]);

  const appendPendingComment = useCallback((comment: PublicCommentItem) => {
    setMyPending((prev) =>
      prev.some((item) => item.id === comment.id) ? prev : [...prev, comment],
    );
  }, []);

  return {
    ready,
    settled,
    failed,
    liked,
    myPending,
    formToken,
    turnstileSiteKey,
    waitForBootstrap,
    refresh: fetchMine,
    setLikedState: setLiked,
    appendPendingComment,
  };
}
