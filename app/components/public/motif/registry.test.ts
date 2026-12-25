import { describe, expect, it, vi } from "vitest";
import type { MotifId } from "#shared/lib/motif";
import { emitMotifBurst, onMotifBurst } from "./burst";
import { MOTIF_FLEURON_SVGS, MOTIF_PIN_SVGS, MOTIF_SEAL_SVGS } from "./icons";
import { loadMotifStageTheme } from "./registry";
import { traceRoundedRect } from "./types";

const ALL_MOTIF_IDS: readonly MotifId[] = [
  "christmas",
  "spring-festival",
  "dragon-boat",
  "mid-autumn",
];

function createMockCanvasContext(withRoundRect: boolean): {
  ctx: CanvasRenderingContext2D;
  drawCalls: number;
} {
  let drawCalls = 0;
  const noop = () => {};
  const recordDraw = () => {
    drawCalls++;
  };
  const mock: Record<string, unknown> = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    arcTo: noop,
    ellipse: noop,
    rect: noop,
    clip: noop,
    setLineDash: noop,
    fill: recordDraw,
    stroke: recordDraw,
    strokeRect: recordDraw,
  };
  if (withRoundRect) {
    mock.roundRect = noop;
  }
  return {
    ctx: mock as unknown as CanvasRenderingContext2D,
    get drawCalls() {
      return drawCalls;
    },
  };
}

describe("motif static icons", () => {
  it("provides valid SVG markup for every built-in MotifId", () => {
    for (const map of [MOTIF_SEAL_SVGS, MOTIF_PIN_SVGS, MOTIF_FLEURON_SVGS]) {
      expect(Object.keys(map).sort()).toEqual([...ALL_MOTIF_IDS].sort());
      for (const id of ALL_MOTIF_IDS) {
        const svg = map[id].trim();
        expect(svg.startsWith("<svg")).toBe(true);
        expect(svg.endsWith("</svg>")).toBe(true);
      }
    }
  });
});

describe("loadMotifStageTheme", () => {
  it("lazily loads every built-in MotifId with corner SVG and valid particle rules", async () => {
    for (const id of ALL_MOTIF_IDS) {
      const theme = await loadMotifStageTheme(id);
      expect(theme.id).toBe(id);

      const cornerSvg = theme.cornerSvg.trim();
      expect(cornerSvg.startsWith("<svg")).toBe(true);
      expect(cornerSvg.endsWith("</svg>")).toBe(true);
      expect(cornerSvg).not.toMatch(/<[^>]*\sopacity="[^"]*"[^>]*class="tree-twinkle/);

      expect(theme.sprites.length).toBeGreaterThan(0);
      expect(theme.particles.length).toBeGreaterThan(0);

      const spriteIds = new Set(theme.sprites.map((s) => s.id));
      expect(spriteIds.size).toBe(theme.sprites.length);

      let totalWeight = 0;
      for (const rule of theme.particles) {
        expect(spriteIds.has(rule.spriteId)).toBe(true);
        expect(rule.weight).toBeGreaterThan(0);
        expect(rule.minSize).toBeGreaterThan(0);
        expect(rule.maxSize).toBeGreaterThanOrEqual(rule.minSize);
        totalWeight += rule.weight;
      }
      expect(totalWeight).toBeCloseTo(1, 5);
    }
  });

  it("renders all sprite painters cleanly in light and dark modes with and without roundRect", async () => {
    for (const id of ALL_MOTIF_IDS) {
      const theme = await loadMotifStageTheme(id);
      for (const sprite of theme.sprites) {
        for (const isDark of [false, true]) {
          for (const withRoundRect of [true, false]) {
            const harness = createMockCanvasContext(withRoundRect);
            expect(() => sprite.draw(harness.ctx, isDark)).not.toThrow();
            expect(harness.drawCalls).toBeGreaterThan(0);
          }
        }
      }
    }
  });
});

describe("traceRoundedRect", () => {
  it("delegates to ctx.roundRect when available and falls back to arcTo otherwise", () => {
    const roundRect = vi.fn();
    const withNative = { roundRect } as unknown as CanvasRenderingContext2D;
    traceRoundedRect(withNative, 1, 2, 20, 30, 4);
    expect(roundRect).toHaveBeenCalledWith(1, 2, 20, 30, 4);

    const moveTo = vi.fn();
    const arcTo = vi.fn();
    const closePath = vi.fn();
    const fallback = { moveTo, arcTo, closePath } as unknown as CanvasRenderingContext2D;
    traceRoundedRect(fallback, 0, 0, 20, 10, 8);
    expect(moveTo).toHaveBeenCalledWith(5, 0);
    expect(arcTo).toHaveBeenCalledTimes(4);
    expect(closePath).toHaveBeenCalledTimes(1);
  });
});

describe("motif burst emitter", () => {
  it("notifies active listeners and respects unsubscribe", () => {
    const first = vi.fn();
    const second = vi.fn();
    const offFirst = onMotifBurst(first);
    const offSecond = onMotifBurst(second);

    emitMotifBurst({ x: 120, y: 48 });
    expect(first).toHaveBeenCalledWith({ x: 120, y: 48 });
    expect(second).toHaveBeenCalledWith({ x: 120, y: 48 });

    offFirst();
    emitMotifBurst({ x: 240, y: 96 });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);

    offSecond();
  });
});
