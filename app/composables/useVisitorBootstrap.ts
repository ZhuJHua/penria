import type { MaybeRefOrGetter, Ref } from "vue";
import type { PublicCommentItem } from "#shared/contracts";
import { isPageTransitionActive, whenPageTransitionIdle } from "~/utils/post-morph";
import { fetchVisitor, type MinePayload } from "~/utils/visitor";

const TOKEN_REFRESH_AGE_MS = 5 * 60 * 60 * 1000;

export interface VisitorBootstrapState {
  ready: Ref<boolean>;
  settled: Ref<boolean>;
  failed: Ref<boolean>;
  liked: Ref<boolean>;
  myPending: Ref<PublicCommentItem[]>;
  formToken: Ref<string | null>;
  turnstileSiteKey: Ref<string | null>;
  waitForBootstrap: () => Promise<MinePayload | null>;
  refresh: () => Promise<MinePayload | null>;
  setLikedState: (liked: boolean) => void;
  appendPendingComment: (comment: PublicCommentItem) => void;
}

export function useVisitorBootstrap(
  targetIdSource: MaybeRefOrGetter<string>,
  targetKind: "post" | "page",
): VisitorBootstrapState {
  const ready = ref(false);
  const settled = ref(false);
  const failed = ref(false);
  const liked = ref(false);
  const myPending = ref<PublicCommentItem[]>([]);
  const formToken = ref<string | null>(null);
  const turnstileSiteKey = ref<string | null>(null);

  let activeTargetId = toValue(targetIdSource);
  let seq = 0;
  let inFlight: Promise<MinePayload | null> | null = null;
  let lastFetchedAt = 0;
  let unmounted = false;

  async function fetchMine(): Promise<MinePayload | null> {
    const requestedId = toValue(targetIdSource);
    const mySeq = ++seq;

    const run = fetchVisitor(requestedId, targetKind);
    inFlight = run;
    const payload = await run;

    if (activeTargetId !== requestedId || seq !== mySeq) {
      return null;
    }
    inFlight = null;

    if (payload) {
      lastFetchedAt = Date.now();
      myPending.value = Array.isArray(payload.comments) ? payload.comments : [];
      liked.value = Boolean(payload.liked);
      formToken.value = typeof payload.formToken === "string" ? payload.formToken : null;
      turnstileSiteKey.value =
        typeof payload.turnstileSiteKey === "string" && payload.turnstileSiteKey
          ? payload.turnstileSiteKey
          : null;
      ready.value = true;
      failed.value = false;
    } else {
      failed.value = true;
    }
    settled.value = true;
    return payload;
  }

  function resetState(id: string) {
    activeTargetId = id;
    inFlight = null;
    ready.value = false;
    settled.value = false;
    failed.value = false;
    liked.value = false;
    myPending.value = [];
    formToken.value = null;
    turnstileSiteKey.value = null;
    lastFetchedAt = 0;
  }

  function onVisibilityChange() {
    if (
      document.visibilityState === "visible" &&
      lastFetchedAt > 0 &&
      Date.now() - lastFetchedAt > TOKEN_REFRESH_AGE_MS
    ) {
      void fetchMine();
    }
  }

  function scheduleFetch(id: string) {
    resetState(id);
    if (!isPageTransitionActive()) {
      void fetchMine();
      return;
    }
    const mySeq = ++seq;
    void whenPageTransitionIdle().then(() => {
      if (!unmounted && activeTargetId === id && seq === mySeq && !inFlight && !ready.value) {
        void fetchMine();
      }
    });
  }

  onMounted(() => {
    scheduleFetch(toValue(targetIdSource));
    document.addEventListener("visibilitychange", onVisibilityChange);
  });

  watch(
    () => toValue(targetIdSource),
    (nextId, prevId) => {
      if (import.meta.client && nextId !== prevId) {
        scheduleFetch(nextId);
      }
    },
  );

  onBeforeUnmount(() => {
    unmounted = true;
    seq++;
    if (import.meta.client) {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
  });

  async function waitForBootstrap(): Promise<MinePayload | null> {
    if (inFlight) return inFlight;
    if (ready.value) {
      return {
        comments: myPending.value,
        liked: liked.value,
        formToken: formToken.value,
        turnstileSiteKey: turnstileSiteKey.value,
      };
    }
    return fetchMine();
  }

  function setLikedState(next: boolean) {
    liked.value = next;
  }

  function appendPendingComment(comment: PublicCommentItem) {
    if (!myPending.value.some((item) => item.id === comment.id)) {
      myPending.value = [...myPending.value, comment];
    }
  }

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
    setLikedState,
    appendPendingComment,
  };
}
