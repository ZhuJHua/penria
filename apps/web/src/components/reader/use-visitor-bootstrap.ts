import { useCallback, useEffect, useRef, useState } from "react";
import { fetchVisitor, type MinePayload } from "../../scripts/visitor";
import type { PublicCommentItem } from "./types";

const TOKEN_REFRESH_AGE_MS = 5 * 60 * 60 * 1000;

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

    const run = fetchVisitor(requestedId, targetKind);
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
