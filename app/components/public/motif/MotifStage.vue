<script setup lang="ts">
import type { MotifDensity, MotifId } from "#shared/schema";
import { onMotifBurst } from "./burst";
import { loadMotifStageTheme } from "./registry";
import type { MotifBurstOrigin, MotifParticleRule, MotifStageTheme } from "./types";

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
const MAX_CANVAS_DPR = 1.5;
// Pacing timer before rAF yields ~30fps on 60/90/120Hz screens without waking rAF on skipped frames.
const AMBIENT_TIMER_MS = 26;
const MAX_DT = 3.5;
const IDLE_TIMEOUT_MS = 1500;
const IDLE_FALLBACK_MS = 200;

const props = defineProps<{
  motif: MotifId;
  density: MotifDensity;
  resolvedTheme: "light" | "dark";
}>();

const route = useRoute();
const canvasRef = ref<HTMLCanvasElement | null>(null);
const canvasReady = ref(false);
const stageTheme = shallowRef<MotifStageTheme | null>(null);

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
let frameTimer: ReturnType<typeof setTimeout> | null = null;
let measureRafId = 0;
let resizeRafId = 0;
let lastFrameTime = 0;
let cancelIdle: (() => void) | null = null;
let canvasListenersAttached = false;
let loadingMotif: MotifId | null = null;
let loadToken = 0;
let pendingBurst: MotifBurstOrigin | null = null;
let reducedMotionQuery: MediaQueryList | null = null;
let mainObserver: MutationObserver | null = null;
let unsubscribeBurst: (() => void) | null = null;

function scheduleIdle(callback: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(callback, { timeout: IDLE_TIMEOUT_MS });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(callback, IDLE_FALLBACK_MS);
  return () => clearTimeout(id);
}

function getCanvasDpr(): number {
  return Math.min(window.devicePixelRatio || 1, MAX_CANVAS_DPR);
}

function pickParticleRule(rules: readonly MotifParticleRule[]): MotifParticleRule {
  const r = Math.random();
  let acc = 0;
  for (const rule of rules) {
    acc += rule.weight;
    if (r <= acc) return rule;
  }
  return rules[0]!;
}

function bakeSprites(theme: MotifStageTheme, dpr: number) {
  spriteCache.clear();
  const isDark = props.resolvedTheme === "dark";
  const spritePx = Math.max(1, Math.round(64 * dpr));
  for (const painter of theme.sprites) {
    const offscreen = document.createElement("canvas");
    offscreen.width = spritePx;
    offscreen.height = spritePx;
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
    return;
  }
  lastDpr = dpr;
  canvasReady.value = true;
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

function spawnParticle(
  rules: readonly MotifParticleRule[],
  w: number,
  h: number,
  randomY: boolean,
): AmbientParticle {
  const spec = pickParticleRule(rules);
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
  const theme = stageTheme.value;
  const preset = DENSITY_PRESETS[props.density];
  if (
    !canvasCtx ||
    !theme ||
    spriteCache.size === 0 ||
    prefersReducedMotion ||
    viewportWidth <= 0
  ) {
    particles = [];
    burstParticles = [];
    stopLoop();
    clearCanvas();
    return;
  }
  const count = viewportWidth < 640 ? preset.countMobile : preset.countDesktop;
  particles = Array.from({ length: count }, () =>
    spawnParticle(theme.particles, viewportWidth, viewportHeight, true),
  );
  ensureLoop();
}

function spawnBurst(origin: MotifBurstOrigin) {
  const theme = stageTheme.value;
  if (!canvasCtx || !theme || spriteCache.size === 0 || prefersReducedMotion) return;

  for (let i = 0; i < BURST_COUNT; i++) {
    const spec = pickParticleRule(theme.particles);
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

function handleBurst(origin: MotifBurstOrigin) {
  if (prefersReducedMotion) {
    if (!stageTheme.value && loadingMotif !== props.motif) {
      cancelIdle?.();
      cancelIdle = null;
      void loadTheme(props.motif);
    }
    return;
  }
  if (stageTheme.value?.id === props.motif) {
    spawnBurst(origin);
    return;
  }
  pendingBurst = origin;
  cancelIdle?.();
  cancelIdle = null;
  if (loadingMotif !== props.motif) {
    void loadTheme(props.motif);
  }
}

function clearCanvas() {
  const canvas = canvasRef.value;
  if (!canvasCtx || !canvas) return;
  canvasCtx.setTransform(1, 0, 0, 1, 0, 0);
  canvasCtx.clearRect(0, 0, canvas.width, canvas.height);
}

function syncCanvasSize(reseed: boolean) {
  const canvas = canvasRef.value;
  const ctx = canvasCtx;
  const theme = stageTheme.value;
  if (!canvas || !ctx || !theme || prefersReducedMotion) return;

  // Read viewport & layout geometry before mutating canvas dimensions to avoid forced reflows.
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w <= 0 || h <= 0) return;
  measureCalmBox();

  viewportWidth = w;
  viewportHeight = h;

  const dpr = getCanvasDpr();
  const nextW = Math.max(1, Math.floor(w * dpr));
  const nextH = Math.max(1, Math.floor(h * dpr));
  const resized = canvas.width !== nextW || canvas.height !== nextH;
  const dprChanged = dpr !== lastDpr;

  if (resized) {
    canvas.width = nextW;
    canvas.height = nextH;
  }

  const needsBake = dprChanged || spriteCache.size === 0;
  if (needsBake) {
    bakeSprites(theme, dpr);
    if (spriteCache.size === 0) return;
  }

  if (reseed || needsBake || Math.abs(w - lastSeedWidth) > 80) {
    lastSeedWidth = w;
    rebuildParticles();
    renderFrame(0);
  } else if (resized) {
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
  if (frameTimer !== null) {
    clearTimeout(frameTimer);
    frameTimer = null;
  }
  lastFrameTime = 0;
}

function scheduleNextFrame() {
  if (rafId || frameTimer !== null || document.visibilityState === "hidden") return;
  if (particles.length === 0 && burstParticles.length === 0) return;

  if (burstParticles.length > 0) {
    rafId = window.requestAnimationFrame(tick);
  } else {
    frameTimer = setTimeout(() => {
      frameTimer = null;
      if (!canvasCtx || document.visibilityState === "hidden") return;
      rafId = window.requestAnimationFrame(tick);
    }, AMBIENT_TIMER_MS);
  }
}

function ensureLoop() {
  if (!canvasCtx || spriteCache.size === 0 || document.visibilityState === "hidden") return;
  if (particles.length === 0 && burstParticles.length === 0) return;
  if (rafId) return;
  if (frameTimer !== null) {
    if (burstParticles.length === 0) return;
    clearTimeout(frameTimer);
    frameTimer = null;
    rafId = window.requestAnimationFrame(tick);
    return;
  }
  lastFrameTime = 0;
  rafId = window.requestAnimationFrame(tick);
}

function drawSprite(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  x: number,
  y: number,
  size: number,
  angle: number,
  alpha: number,
  dpr: number,
) {
  ctx.globalAlpha = alpha;
  if (angle === 0) {
    ctx.setTransform(dpr, 0, 0, dpr, x * dpr, y * dpr);
  } else {
    const cos = Math.cos(angle) * dpr;
    const sin = Math.sin(angle) * dpr;
    ctx.setTransform(cos, sin, -sin, cos, x * dpr, y * dpr);
  }
  ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
}

function renderFrame(dt: number) {
  const ctx = canvasCtx;
  const canvas = canvasRef.value;
  const theme = stageTheme.value;
  if (!ctx || !canvas || !theme) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const w = viewportWidth;
  const h = viewportHeight;
  const dpr = lastDpr || 1;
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
          particles[i] = spawnParticle(theme.particles, w, h, false);
          continue;
        }
        if (p.x < -p.size) p.x = w + p.size * 0.8;
        if (p.x > w + p.size) p.x = -p.size * 0.8;
      }

      const sprite = spriteCache.get(p.spriteId);
      if (!sprite) continue;

      const alpha = Math.max(
        0,
        Math.min(1, baseAlpha * (0.65 + p.depth * 0.35) * calmMultiplier(p.x)),
      );
      drawSprite(ctx, sprite, p.x, p.y, p.size, p.angle, alpha, dpr);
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
    const size = b.size * (0.6 + b.life * 0.4);
    drawSprite(ctx, sprite, b.x, b.y, size, b.rot, Math.min(1, b.life * 1.15), dpr);
  }
}

function tick(now: number) {
  rafId = 0;
  if (!canvasCtx || document.visibilityState === "hidden") return;

  const dt = lastFrameTime > 0 ? Math.min(MAX_DT, (now - lastFrameTime) / 16.667) : 1;
  lastFrameTime = now;

  renderFrame(dt);
  scheduleNextFrame();
}

function attachCanvasListeners() {
  if (canvasListenersAttached) return;
  canvasListenersAttached = true;
  window.addEventListener("resize", handleResize);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  const mainEl = document.getElementById("main");
  if (mainEl && typeof MutationObserver === "function") {
    mainObserver = new MutationObserver(scheduleMeasureCalmBox);
    mainObserver.observe(mainEl, { childList: true });
  }
}

function detachCanvasListeners() {
  canvasListenersAttached = false;
  if (measureRafId) {
    window.cancelAnimationFrame(measureRafId);
    measureRafId = 0;
  }
  if (resizeRafId) {
    window.cancelAnimationFrame(resizeRafId);
    resizeRafId = 0;
  }
  window.removeEventListener("resize", handleResize);
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  mainObserver?.disconnect();
  mainObserver = null;
}

function teardownCanvas() {
  detachCanvasListeners();
  particles = [];
  burstParticles = [];
  spriteCache.clear();
  lastDpr = 0;
  stopLoop();
  clearCanvas();
  canvasReady.value = false;
}

function clearStageVisuals() {
  stageTheme.value = null;
  teardownCanvas();
}

function initCanvasForTheme() {
  if (prefersReducedMotion || !stageTheme.value) return;
  canvasCtx ??= canvasRef.value?.getContext("2d") ?? null;
  if (!canvasCtx) return;

  attachCanvasListeners();
  spriteCache.clear();
  syncCanvasSize(true);

  if (pendingBurst) {
    const origin = pendingBurst;
    pendingBurst = null;
    spawnBurst(origin);
  }
}

function handleResize() {
  if (resizeRafId) return;
  resizeRafId = window.requestAnimationFrame(() => {
    resizeRafId = 0;
    syncCanvasSize(false);
  });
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
    pendingBurst = null;
    teardownCanvas();
  } else if (stageTheme.value) {
    initCanvasForTheme();
  } else if (!cancelIdle && loadingMotif !== props.motif) {
    void loadTheme(props.motif);
  }
}

async function loadTheme(motif: MotifId) {
  const token = ++loadToken;
  loadingMotif = motif;
  let loaded: MotifStageTheme;
  try {
    loaded = await loadMotifStageTheme(motif);
  } catch {
    if (token !== loadToken) return;
    loadingMotif = null;
    pendingBurst = null;
    clearStageVisuals();
    return;
  }
  if (token !== loadToken) return;

  loadingMotif = null;
  stageTheme.value = loaded;
  initCanvasForTheme();
}

watch(
  () => props.motif,
  (nextMotif) => {
    pendingBurst = null;
    if (cancelIdle) return;
    clearStageVisuals();
    void loadTheme(nextMotif);
  },
);

watch(
  () => props.resolvedTheme,
  () => {
    if (!canvasCtx || !stageTheme.value || prefersReducedMotion) return;
    if (getCanvasDpr() !== lastDpr) {
      spriteCache.clear();
      syncCanvasSize(false);
      return;
    }
    bakeSprites(stageTheme.value, lastDpr);
    if (spriteCache.size === 0) return;
    if (particles.length === 0) rebuildParticles();
    renderFrame(0);
  },
);

watch(
  () => props.density,
  () => {
    if (!canvasCtx || !stageTheme.value || prefersReducedMotion) return;
    rebuildParticles();
    renderFrame(0);
  },
);

watch(
  () => route.fullPath,
  async () => {
    if (!canvasListenersAttached || !canvasCtx || prefersReducedMotion) return;
    await nextTick();
    if (!canvasListenersAttached || !canvasCtx) return;
    scheduleMeasureCalmBox();
  },
);

onMounted(() => {
  reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  prefersReducedMotion = reducedMotionQuery.matches;
  reducedMotionQuery.addEventListener("change", handleReducedMotionChange);
  unsubscribeBurst = onMotifBurst(handleBurst);

  if (loadingMotif === null && !stageTheme.value) {
    cancelIdle = scheduleIdle(() => {
      cancelIdle = null;
      void loadTheme(props.motif);
    });
  }
});

onBeforeUnmount(() => {
  loadToken++;
  loadingMotif = null;
  cancelIdle?.();
  cancelIdle = null;
  pendingBurst = null;
  reducedMotionQuery?.removeEventListener("change", handleReducedMotionChange);
  unsubscribeBurst?.();
  teardownCanvas();
  canvasCtx = null;
});
</script>

<template>
  <div
    :class="[
      'motif-corner pointer-events-none fixed top-[16px] left-[20px] z-(--z-ambient) hidden select-none transition-opacity duration-300 ease-out motion-reduce:transition-none min-[1280px]:block',
      stageTheme ? 'opacity-85' : 'opacity-0',
    ]"
    aria-hidden="true"
    v-html="stageTheme?.cornerSvg ?? ''"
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
