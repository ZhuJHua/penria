import type { MotifBurstOrigin } from "./types";

type MotifBurstListener = (origin: MotifBurstOrigin) => void;

const burstListeners = new Set<MotifBurstListener>();

export function emitMotifBurst(origin: MotifBurstOrigin): void {
  for (const listener of [...burstListeners]) {
    listener(origin);
  }
}

export function onMotifBurst(listener: MotifBurstListener): () => void {
  burstListeners.add(listener);
  return () => {
    burstListeners.delete(listener);
  };
}
