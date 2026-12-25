import type { MotifId } from "#shared/schema";
import { christmasTheme } from "./themes/christmas";
import { dragonBoatTheme } from "./themes/dragon-boat";
import { midAutumnTheme } from "./themes/mid-autumn";
import { springFestivalTheme } from "./themes/spring-festival";
import type { MotifBurstOrigin, MotifVisualTheme } from "./types";

export const MOTIF_VISUAL_REGISTRY: Readonly<Record<MotifId, MotifVisualTheme>> = {
  christmas: christmasTheme,
  "spring-festival": springFestivalTheme,
  "dragon-boat": dragonBoatTheme,
  "mid-autumn": midAutumnTheme,
};

export function getMotifVisualTheme(motif: MotifId): MotifVisualTheme {
  return MOTIF_VISUAL_REGISTRY[motif];
}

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
