import type { MotifBurstOrigin } from "./types";

type MotifBurstListener = (origin: MotifBurstOrigin) => void;

const burstListeners = new Set<MotifBurstListener>();
let pendingBurst: MotifBurstOrigin | null = null;
let onUnclaimedBurst: (() => void) | null = null;

export function emitMotifBurst(origin: MotifBurstOrigin): void {
  if (burstListeners.size === 0) {
    pendingBurst = origin;
    onUnclaimedBurst?.();
    return;
  }
  for (const listener of [...burstListeners]) {
    listener(origin);
  }
}

export function clearPendingMotifBurst(): void {
  pendingBurst = null;
}

export function onUnclaimedMotifBurst(callback: (() => void) | null): void {
  onUnclaimedBurst = callback;
}

export function onMotifBurst(listener: MotifBurstListener): () => void {
  burstListeners.add(listener);
  if (pendingBurst) {
    const queued = pendingBurst;
    pendingBurst = null;
    listener(queued);
  }
  return () => {
    burstListeners.delete(listener);
  };
}
