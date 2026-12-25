import type { MotifId } from "#shared/lib/motif";

export interface MotifSpritePainter {
  id: string;
  /** Pure-code vector painter in a 64x64 logical coordinate space */
  draw: (ctx: CanvasRenderingContext2D, isDark: boolean) => void;
}

export interface MotifParticleRule {
  spriteId: string;
  weight: number;
  minSize: number;
  maxSize: number;
  sway: number;
  tumble: number;
  motion?: "tumble" | "pendulum" | "drift-x";
}

export interface MotifStageTheme {
  id: MotifId;
  /** Top-left marginal illustration SVG markup (e.g. 96x120 Christmas Tree) */
  cornerSvg: string;
  sprites: readonly MotifSpritePainter[];
  particles: readonly MotifParticleRule[];
}

export interface MotifBurstOrigin {
  x: number;
  y: number;
}

/**
 * Adds a rounded rectangle subpath to the current Canvas 2D path, falling back
 * to standard arcTo segments when `ctx.roundRect` is unavailable.
 */
export function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, width, height, radius);
    return;
  }
  const r = Math.min(radius, width / 2, height / 2);
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}
