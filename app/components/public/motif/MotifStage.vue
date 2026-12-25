<script setup lang="ts">
import type { MotifDensity, MotifId } from "#shared/schema";
import { getMotifVisualTheme, onMotifBurst } from "./registry";
import type { MotifBurstOrigin, MotifParticleRule } from "./types";

interface DensityPreset {
  countDesktop: number;
  countMobile: number;
  baseAlphaLight: number;
  baseAlphaDark: number;
  centerSpawnRatio: number;
}

interface AmbientParticle {
  spriteId: string;
  motion: "tumble" | "pendulum" | "drift-x";
  x: number;
  y: number;
  size: number;
  depth: number;
  vy: number;
  vx: number;
  swayAmp: number;
  phase: number;
  phaseSpeed: number;
  angle: number;
  tumble: number;
}

interface BurstParticle {
  spriteId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  life: number;
}

interface CalmBox {
  left: number;
  right: number;
  factor: number;
}

const DENSITY_PRESETS: Record<MotifDensity, DensityPreset> = {
  subtle: {
    countDesktop: 22,
    countMobile: 12,
    baseAlphaLight: 0.5,
    baseAlphaDark: 0.55,
    centerSpawnRatio: 0.14,
  },
  balanced: {
    countDesktop: 38,
    countMobile: 22,
    baseAlphaLight: 0.72,
    baseAlphaDark: 0.78,
    centerSpawnRatio: 0.24,
  },
  festive: {
    countDesktop: 58,
    countMobile: 34,
    baseAlphaLight: 0.88,
    baseAlphaDark: 0.9,
    centerSpawnRatio: 0.42,
  },
};

const CALM_FEATHER_PX = 32;
const BURST_COUNT = 14;

const props = defineProps<{
  motif: MotifId;
  density: MotifDensity;
  resolvedTheme: "light" | "dark";
}>();

const route = useRoute();
const canvasRef = ref<HTMLCanvasElement | null>(null);
const canvasReady = ref(false);
const theme = computed(() => getMotifVisualTheme(props.motif));

const spriteCache = new Map<string, HTMLCanvasElement>();
let canvasCtx: CanvasRenderingContext2D | null = null;
let particles: AmbientParticle[] = [];
let burstParticles: BurstParticle[] = [];
let calmBox: CalmBox | null = null;
let viewportWidth = 0;
let viewportHeight = 0;
let lastSeedWidth = 0;
let lastDpr = 0;
let prefersReducedMotion = false;
let rafId = 0;
let measureRafId = 0;
let lastFrameTime = 0;
let reducedMotionQuery: MediaQueryList | null = null;
let mainObserver: MutationObserver | null = null;
let unsubscribeBurst: (() => void) | null = null;

function pickParticleRule(rules: readonly MotifParticleRule[]): MotifParticleRule {
  const r = Math.random();
  let acc = 0;
  for (const rule of rules) {
    acc += rule.weight;
    if (r <= acc) return rule;
  }
  return rules[0]!;
}

function bakeSprites(dpr: number): boolean {
  const wasEmpty = spriteCache.size === 0;
  spriteCache.clear();
  const isDark = props.resolvedTheme === "dark";
  for (const painter of theme.value.sprites) {
    const offscreen = document.createElement("canvas");
    offscreen.width = Math.max(1, Math.round(64 * dpr));
    offscreen.height = Math.max(1, Math.round(64 * dpr));
    const ctx = offscreen.getContext("2d");
    if (!ctx) continue;
    ctx.scale(dpr, dpr);
    painter.draw(ctx, isDark);
    spriteCache.set(painter.id, offscreen);
  }
  if (spriteCache.size === 0) {
    lastDpr = 0;
    particles = [];
    burstParticles = [];
    stopLoop();
    clearCanvas();
    canvasReady.value = false;
    return false;
  }
  lastDpr = dpr;
  canvasReady.value = true;
  return wasEmpty;
}

function measureCalmBox() {
  const isProse = Boolean(document.querySelector("#main .penria-prose"));
  const factor = isProse ? 0.18 : 0.24;
  for (const selector of ["#main [data-public-columns]", "#main .penria-prose", "#main > div"]) {
    const rect = document.querySelector<HTMLElement>(selector)?.getBoundingClientRect();
    if (rect && rect.width > 0) {
      calmBox = { left: rect.left, right: rect.right, factor };
      return;
    }
  }
  calmBox = null;
}

function scheduleMeasureCalmBox() {
  if (measureRafId) {
    window.cancelAnimationFrame(measureRafId);
  }
  measureRafId = window.requestAnimationFrame(() => {
    measureRafId = 0;
    measureCalmBox();
  });
}

function spawnParticle(w: number, h: number, randomY: boolean): AmbientParticle {
  const spec = pickParticleRule(theme.value.particles);
  const preset = DENSITY_PRESETS[props.density];

  const roll = Math.random();
  const sideShare = (1 - preset.centerSpawnRatio) / 2;
  let x: number;
  if (roll < sideShare) {
    x = Math.random() * (w * 0.27);
  } else if (roll < sideShare * 2) {
    x = w - Math.random() * (w * 0.27);
  } else {
    x = Math.random() * w;
  }

  const depth = 0.55 + Math.random() * 0.45;
  const size = (spec.minSize + Math.random() * (spec.maxSize - spec.minSize)) * (0.8 + depth * 0.3);
  const motion = spec.motion ?? "tumble";

  return {
    spriteId: spec.spriteId,
    motion,
    x,
    y: randomY ? Math.random() * h : -size - Math.random() * 45,
    size,
    depth,
    vy: (0.34 + Math.random() * 0.42) * depth,
    vx: motion === "drift-x" ? 0.28 + Math.random() * 0.25 : (Math.random() - 0.5) * 0.22,
    swayAmp: spec.sway,
    phase: Math.random() * Math.PI * 2,
    phaseSpeed: 0.016 + Math.random() * 0.012,
    angle: motion === "pendulum" || motion === "drift-x" ? 0 : Math.random() * Math.PI * 2,
    tumble: spec.tumble * (Math.random() > 0.5 ? 1 : -1),
  };
}

function rebuildParticles() {
  const preset = DENSITY_PRESETS[props.density];
  if (!canvasCtx || spriteCache.size === 0 || prefersReducedMotion || viewportWidth <= 0) {
    particles = [];
    burstParticles = [];
    stopLoop();
    clearCanvas();
    return;
  }
  const count = viewportWidth < 640 ? preset.countMobile : preset.countDesktop;
  particles = Array.from({ length: count }, () =>
    spawnParticle(viewportWidth, viewportHeight, true),
  );
  ensureLoop();
}

function spawnBurst(origin: MotifBurstOrigin) {
  if (!canvasCtx || spriteCache.size === 0 || prefersReducedMotion) return;
  const rules = theme.value.particles;

  for (let i = 0; i < BURST_COUNT; i++) {
    const spec = pickParticleRule(rules);
    const angle = (Math.PI * 2 * i) / BURST_COUNT + (Math.random() - 0.5) * 0.28;
    const speed = 1.4 + Math.random() * 2.4;
    burstParticles.push({
      spriteId: spec.spriteId,
      x: origin.x,
      y: origin.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1.1,
      size: 16 + Math.random() * 10,
      rot: (Math.random() - 0.5) * 0.6,
      vrot: (Math.random() - 0.5) * 0.06,
      life: 1,
    });
  }
  ensureLoop();
}

function clearCanvas() {
  if (!canvasCtx) return;
  canvasCtx.clearRect(0, 0, viewportWidth, viewportHeight);
}

function syncCanvasSize(reseed: boolean) {
  const canvas = canvasRef.value;
  const ctx = canvasCtx;
  if (!canvas || !ctx) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w <= 0 || h <= 0) return;

  viewportWidth = w;
  viewportHeight = h;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const nextW = Math.max(1, Math.floor(w * dpr));
  const nextH = Math.max(1, Math.floor(h * dpr));
  const resized = canvas.width !== nextW || canvas.height !== nextH;
  const dprChanged = dpr !== lastDpr;

  if (resized) {
    canvas.width = nextW;
    canvas.height = nextH;
  }
  if (resized || dprChanged) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const recoveredSprites = dprChanged || spriteCache.size === 0 ? bakeSprites(dpr) : false;

  measureCalmBox();

  if (reseed || recoveredSprites || Math.abs(w - lastSeedWidth) > 80) {
    lastSeedWidth = w;
    rebuildParticles();
    if (recoveredSprites) renderFrame(0);
  } else if (resized || dprChanged) {
    renderFrame(0);
  }
}

function calmMultiplier(x: number): number {
  if (!calmBox) return 1;
  if (x >= calmBox.left && x <= calmBox.right) return calmBox.factor;
  if (x < calmBox.left - CALM_FEATHER_PX || x > calmBox.right + CALM_FEATHER_PX) return 1;
  const dist = x < calmBox.left ? calmBox.left - x : x - calmBox.right;
  const blend = dist / CALM_FEATHER_PX;
  return calmBox.factor + (1 - calmBox.factor) * blend;
}

function stopLoop() {
  if (rafId) {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }
  lastFrameTime = 0;
}

function ensureLoop() {
  if (!canvasCtx || spriteCache.size === 0 || rafId || document.visibilityState === "hidden")
    return;
  if (particles.length === 0 && burstParticles.length === 0) return;
  lastFrameTime = 0;
  rafId = window.requestAnimationFrame(tick);
}

function renderFrame(dt: number) {
  const ctx = canvasCtx;
  if (!ctx) return;

  const w = viewportWidth;
  const h = viewportHeight;
  ctx.clearRect(0, 0, w, h);

  const preset = DENSITY_PRESETS[props.density];
  const baseAlpha = props.resolvedTheme === "dark" ? preset.baseAlphaDark : preset.baseAlphaLight;

  if (!prefersReducedMotion && particles.length > 0) {
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i]!;
      if (dt > 0) {
        p.phase += p.phaseSpeed * dt;
        p.x += (p.vx + Math.sin(p.phase) * p.swayAmp) * dt;
        p.y += p.vy * dt;

        if (p.motion === "pendulum") {
          p.angle = Math.sin(p.phase) * 0.28;
        } else if (p.motion === "tumble") {
          p.angle += p.tumble * dt;
        }

        if (p.y > h + p.size) {
          particles[i] = spawnParticle(w, h, false);
          continue;
        }
        if (p.x < -p.size) p.x = w + p.size * 0.8;
        if (p.x > w + p.size) p.x = -p.size * 0.8;
      }

      const sprite = spriteCache.get(p.spriteId);
      if (!sprite) continue;

      const alpha = baseAlpha * (0.65 + p.depth * 0.35) * calmMultiplier(p.x);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.drawImage(sprite, -p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }
  }

  for (let i = burstParticles.length - 1; i >= 0; i--) {
    const b = burstParticles[i]!;
    if (dt > 0) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vy += 0.055 * dt;
      b.vx *= 0.985 ** dt;
      b.rot += b.vrot * dt;
      b.life -= 0.02 * dt;
      if (b.life <= 0) {
        burstParticles.splice(i, 1);
        continue;
      }
    }
    const sprite = spriteCache.get(b.spriteId);
    if (!sprite) continue;
    ctx.save();
    ctx.globalAlpha = Math.min(1, b.life * 1.15);
    ctx.translate(b.x, b.y);
    ctx.rotate(b.rot);
    const s = b.size * (0.6 + b.life * 0.4);
    ctx.drawImage(sprite, -s / 2, -s / 2, s, s);
    ctx.restore();
  }
}

function tick(now: number) {
  rafId = 0;
  if (!canvasCtx || document.visibilityState === "hidden") return;

  const dt = lastFrameTime > 0 ? Math.min(2.5, (now - lastFrameTime) / 16.667) : 1;
  lastFrameTime = now;

  renderFrame(dt);

  if (particles.length > 0 || burstParticles.length > 0) {
    rafId = window.requestAnimationFrame(tick);
  }
}

function handleResize() {
  syncCanvasSize(false);
}

function handleVisibilityChange() {
  if (document.visibilityState === "hidden") {
    stopLoop();
  } else {
    ensureLoop();
  }
}

function handleReducedMotionChange(event: MediaQueryListEvent) {
  prefersReducedMotion = event.matches;
  if (prefersReducedMotion) {
    burstParticles = [];
    particles = [];
    stopLoop();
    clearCanvas();
  } else {
    rebuildParticles();
  }
}

watch([() => props.motif, () => props.resolvedTheme], ([nextMotif], [prevMotif]) => {
  if (!canvasCtx) return;
  const recoveredSprites = bakeSprites(Math.min(window.devicePixelRatio || 1, 2));
  if (nextMotif !== prevMotif || recoveredSprites) {
    if (nextMotif !== prevMotif) burstParticles = [];
    rebuildParticles();
  }
  renderFrame(0);
});

watch(
  () => props.density,
  () => {
    if (!canvasCtx) return;
    rebuildParticles();
    renderFrame(0);
  },
);

watch(
  () => route.fullPath,
  async () => {
    if (!canvasCtx) return;
    await nextTick();
    if (!canvasCtx) return;
    scheduleMeasureCalmBox();
  },
);

onMounted(() => {
  canvasCtx = canvasRef.value?.getContext("2d") ?? null;
  if (!canvasCtx) return;

  reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  prefersReducedMotion = reducedMotionQuery.matches;
  reducedMotionQuery.addEventListener("change", handleReducedMotionChange);

  syncCanvasSize(true);
  renderFrame(0);

  window.addEventListener("resize", handleResize);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  const mainEl = document.getElementById("main");
  if (mainEl && typeof MutationObserver === "function") {
    mainObserver = new MutationObserver(scheduleMeasureCalmBox);
    mainObserver.observe(mainEl, { childList: true });
  }
  unsubscribeBurst = onMotifBurst(spawnBurst);
});

onBeforeUnmount(() => {
  stopLoop();
  if (measureRafId) {
    window.cancelAnimationFrame(measureRafId);
    measureRafId = 0;
  }
  window.removeEventListener("resize", handleResize);
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  reducedMotionQuery?.removeEventListener("change", handleReducedMotionChange);
  mainObserver?.disconnect();
  mainObserver = null;
  unsubscribeBurst?.();
  canvasCtx = null;
  spriteCache.clear();
  particles = [];
  burstParticles = [];
});
</script>

<template>
  <div
    class="motif-corner pointer-events-none fixed top-[16px] left-[20px] z-(--z-ambient) hidden select-none opacity-85 min-[1280px]:block"
    aria-hidden="true"
    v-html="theme.cornerSvg"
  />
  <canvas
    ref="canvasRef"
    :class="[
      'pointer-events-none fixed inset-0 z-(--z-ambient) h-full w-full transition-opacity duration-300 ease-out motion-reduce:transition-none',
      canvasReady ? 'opacity-100' : 'opacity-0',
    ]"
    aria-hidden="true"
  />
</template>

<style>
.motif-corner {
  --snow-lit: #f2f8fb;
  --snow-mid: #d3e5ee;
  --snow-shade: #b4cddb;
  --snow-ridge: #86aabce0;
  --sky-wash: #cfe3ee;
}

:root[data-theme="dark"] .motif-corner,
:root.dark .motif-corner {
  --snow-lit: #d4e4ed;
  --snow-mid: #7d99a8;
  --snow-shade: #3d5563;
  --snow-ridge: #95b3c2b3;
  --sky-wash: #294557;
}

@keyframes motif-tree-glow {
  0%,
  100% {
    opacity: 0.55;
  }
  50% {
    opacity: 1;
  }
}

.motif-corner .tree-twinkle {
  animation: motif-tree-glow 2.6s ease-in-out infinite;
}

.motif-corner .tree-twinkle-delayed {
  animation: motif-tree-glow 2.6s ease-in-out 1.3s infinite;
}

@media (prefers-reduced-motion: reduce) {
  .motif-corner .tree-twinkle,
  .motif-corner .tree-twinkle-delayed {
    animation: none;
  }
}
</style>
