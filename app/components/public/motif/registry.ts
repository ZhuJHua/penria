import type { MotifId } from "#shared/lib/motif";
import type { MotifStageTheme } from "./types";

const MOTIF_STAGE_LOADERS: Readonly<Record<MotifId, () => Promise<MotifStageTheme>>> = {
  christmas: () => import("./themes/christmas").then((m) => m.christmasTheme),
  "spring-festival": () => import("./themes/spring-festival").then((m) => m.springFestivalTheme),
  "dragon-boat": () => import("./themes/dragon-boat").then((m) => m.dragonBoatTheme),
  "mid-autumn": () => import("./themes/mid-autumn").then((m) => m.midAutumnTheme),
};

export function loadMotifStageTheme(motif: MotifId): Promise<MotifStageTheme> {
  return MOTIF_STAGE_LOADERS[motif]();
}
