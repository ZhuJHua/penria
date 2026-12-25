import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as vue from "vue";
import {
  computed,
  createRenderer,
  defineAsyncComponent,
  defineComponent,
  h,
  markRaw,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  watch,
} from "vue";
import { compileScript, parse } from "vue/compiler-sfc";
import type { MotifDensity, MotifId } from "#shared/schema";
import * as burst from "./burst";
import {
  clearPendingMotifBurst,
  emitMotifBurst,
  onMotifBurst,
  onUnclaimedMotifBurst,
} from "./burst";
import { MOTIF_FLEURON_SVGS, MOTIF_PIN_SVGS, MOTIF_SEAL_SVGS } from "./icons";
import { loadMotifStageTheme } from "./registry";
import { type MotifStageTheme, traceRoundedRect } from "./types";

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

    // Preserve symmetric holly-leaf Bezier control points on the Christmas seal.
    expect(MOTIF_SEAL_SVGS.christmas).toContain(
      "M11 14.2c4.2-.2 7.4-3.2 7.8-7.4-4-.4-7 2.1-7.8 7.4Z",
    );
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
  afterEach(() => {
    clearPendingMotifBurst();
  });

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

  it("buffers one pre-mount burst until subscribe and clears on demand", () => {
    emitMotifBurst({ x: 10, y: 20 });
    emitMotifBurst({ x: 30, y: 40 });

    const late = vi.fn();
    const off = onMotifBurst(late);
    expect(late).toHaveBeenCalledTimes(1);
    expect(late).toHaveBeenCalledWith({ x: 30, y: 40 });
    off();

    emitMotifBurst({ x: 50, y: 60 });
    clearPendingMotifBurst();
    const second = vi.fn();
    const offSecond = onMotifBurst(second);
    expect(second).not.toHaveBeenCalled();
    offSecond();
  });
});

interface FakeNode {
  tag: string;
  parent: FakeNode | null;
  props: Record<string, unknown>;
  children: FakeNode[];
  width: number;
  height: number;
  getContext?: (type: string) => CanvasRenderingContext2D | null;
}

function makeFakeTheme(id: MotifId): MotifStageTheme {
  return {
    id,
    cornerSvg: `<svg data-theme="${id}"></svg>`,
    sprites: [{ id: `${id}-dot`, draw: (ctx) => ctx.fill() }],
    particles: [
      { spriteId: `${id}-dot`, weight: 1, minSize: 8, maxSize: 12, sway: 0.2, tumble: 0.01 },
    ],
  };
}

function compileMotifStage(loader: (id: MotifId) => Promise<MotifStageTheme>): vue.Component {
  const fullPath = resolve(import.meta.dirname, "MotifStage.vue");
  const { descriptor } = parse(readFileSync(fullPath, "utf8"), { filename: fullPath });
  const compiled = compileScript(descriptor, { id: "MotifStage.vue", inlineTemplate: true });
  const transpiled = ts.transpileModule(compiled.content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod: { exports: Record<string, unknown> } = { exports: {} };
  const localRequire = (spec: string) => {
    if (spec === "vue") return vue;
    if (spec === "./burst") return burst;
    if (spec === "./registry") return { loadMotifStageTheme: loader };
    throw new Error(`Unexpected import: ${spec}`);
  };
  new Function(
    "require",
    "exports",
    "module",
    "ref",
    "shallowRef",
    "watch",
    "nextTick",
    "onMounted",
    "onBeforeUnmount",
    "useRoute",
    transpiled.outputText,
  )(
    localRequire,
    mod.exports,
    mod,
    ref,
    shallowRef,
    watch,
    nextTick,
    onMounted,
    onBeforeUnmount,
    () => ({ fullPath: "/" }),
  );
  return mod.exports.default as vue.Component;
}

function compilePublicFrame(
  loadStage: () => vue.Component,
  motifRef: vue.Ref<MotifId | null>,
): vue.Component {
  const fullPath = resolve(import.meta.dirname, "../PublicFrame.vue");
  const { descriptor } = parse(readFileSync(fullPath, "utf8"), { filename: fullPath });
  const compiled = compileScript(descriptor, { id: "PublicFrame.vue", inlineTemplate: true });
  const transpiled = ts.transpileModule(compiled.content, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const Stub = defineComponent({
    setup:
      (_, { slots }) =>
      () =>
        slots.default?.() ?? null,
  });
  const mod: { exports: Record<string, unknown> } = { exports: {} };
  const localRequire = (spec: string) => {
    if (spec === "vue") return vue;
    if (spec === "pinia") return { storeToRefs: (store: Record<string, unknown>) => store };
    if (spec === "lucide-vue-next")
      return { ArrowLeft: Stub, ArrowUpRight: Stub, Menu: Stub, Search: Stub };
    if (spec === "#shared/i18n") return { t: (_locale: string, key: string) => key };
    if (spec === "#shared/lib/motif") return { msUntilNextMotifDay: () => 86_400_000 };
    if (spec === "~/components/public/motif/burst") return burst;
    if (spec === "~/components/public/motif/MotifStage.vue") {
      return { __esModule: true, default: loadStage() };
    }
    if (spec === "~/composables/useSystemThemeSync") return { useSystemThemeSync: () => {} };
    if (spec === "~/utils/public-frame") return { OPEN_SEARCH_KEY: Symbol("open-search") };
    if (spec === "~/stores/site") {
      return {
        useSiteStore: () => ({
          site: ref({ title: "Penria", footerHtml: "" }),
          navigation: ref([]),
          sidebar: ref({}),
          locale: ref("en"),
          theme: ref("light"),
          resolvedTheme: ref<"light" | "dark">("light"),
          effectiveMotif: motifRef,
          motifDensity: ref<MotifDensity>("balanced"),
          cycleTheme: () => {},
          toggleLocale: () => {},
          refreshReferenceTime: () => {},
        }),
      };
    }
    return { __esModule: true, default: Stub };
  };
  new Function(
    "require",
    "exports",
    "module",
    "ref",
    "computed",
    "watch",
    "provide",
    "onMounted",
    "onBeforeUnmount",
    "defineAsyncComponent",
    "useRoute",
    "clearError",
    transpiled.outputText,
  )(
    localRequire,
    mod.exports,
    mod,
    ref,
    computed,
    watch,
    provide,
    onMounted,
    onBeforeUnmount,
    defineAsyncComponent,
    () => ({ fullPath: "/", meta: {} }),
    () => {},
  );
  return mod.exports.default as vue.Component;
}

function findNode(root: FakeNode, predicate: (node: FakeNode) => boolean): FakeNode | undefined {
  for (const child of root.children) {
    if (predicate(child)) return child;
    const nested = findNode(child, predicate);
    if (nested) return nested;
  }
  return undefined;
}

async function flushMicrotasks() {
  for (let i = 0; i < 4; i++) await Promise.resolve();
  await nextTick();
}

describe("MotifStage lifecycle", () => {
  const activeUnmounts: Array<() => void> = [];

  afterEach(() => {
    while (activeUnmounts.length > 0) activeUnmounts.pop()?.();
    onUnclaimedMotifBurst(null);
    clearPendingMotifBurst();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function setupDomEnvironment(
    opts: { reducedMotion?: boolean; allowOffscreenCtx?: boolean } = {},
  ) {
    let idleCb: (() => void) | null = null;
    let nextRafId = 1;
    let allowOffscreenCtx = opts.allowOffscreenCtx ?? true;
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    const drawImage = vi.fn();
    const setTransform = vi.fn();
    const clearRect = vi.fn();
    const getBoundingClientRect = vi.fn(() => ({ left: 100, right: 700, width: 600 }));
    const resizeListeners = new Set<() => void>();
    const reducedMotionListeners = new Set<(event: MediaQueryListEvent) => void>();
    let observedMain = false;

    const makeCtx = () =>
      ({
        ...createMockCanvasContext(true).ctx,
        globalAlpha: 1,
        setTransform,
        clearRect,
        drawImage,
      }) as unknown as CanvasRenderingContext2D;

    vi.stubGlobal("window", {
      innerWidth: 1280,
      innerHeight: 800,
      devicePixelRatio: 1,
      matchMedia: () => ({
        matches: Boolean(opts.reducedMotion),
        addEventListener: (_name: string, fn: (event: MediaQueryListEvent) => void) => {
          reducedMotionListeners.add(fn);
        },
        removeEventListener: (_name: string, fn: (event: MediaQueryListEvent) => void) => {
          reducedMotionListeners.delete(fn);
        },
      }),
      requestIdleCallback: (cb: () => void) => {
        idleCb = cb;
        return 1;
      },
      cancelIdleCallback: () => {
        idleCb = null;
      },
      requestAnimationFrame: (cb: FrameRequestCallback) => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
      },
      cancelAnimationFrame: (id: number) => {
        rafCallbacks.delete(id);
      },
      addEventListener: (name: string, fn: () => void) => {
        if (name === "resize") resizeListeners.add(fn);
      },
      removeEventListener: (name: string, fn: () => void) => {
        if (name === "resize") resizeListeners.delete(fn);
      },
    });
    vi.stubGlobal("document", {
      visibilityState: "visible",
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => (allowOffscreenCtx ? makeCtx() : null),
      }),
      getElementById: (id: string) => (id === "main" ? { id } : null),
      querySelector: () => ({ getBoundingClientRect }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal(
      "MutationObserver",
      class {
        observe() {
          observedMain = true;
        }
        disconnect() {
          observedMain = false;
        }
      },
    );

    const makeNode = (tag: string): FakeNode =>
      markRaw({
        tag,
        parent: null,
        props: {},
        children: [],
        width: 0,
        height: 0,
        ...(tag === "canvas" ? { getContext: makeCtx } : {}),
      });

    const renderer = createRenderer<FakeNode, FakeNode>({
      createElement: makeNode,
      createText: () => makeNode("#text"),
      createComment: () => makeNode("#comment"),
      setText: () => {},
      setElementText: () => {},
      insert: (child, parent, anchor) => {
        child.parent = parent;
        const idx = anchor ? parent.children.indexOf(anchor) : -1;
        if (idx >= 0) parent.children.splice(idx, 0, child);
        else parent.children.push(child);
      },
      remove: (child) => {
        const list = child.parent?.children;
        if (!list) return;
        const idx = list.indexOf(child);
        if (idx >= 0) list.splice(idx, 1);
        child.parent = null;
      },
      parentNode: (node) => node.parent,
      nextSibling: (node) => {
        const list = node.parent?.children;
        if (!list) return null;
        const idx = list.indexOf(node);
        return idx >= 0 ? (list[idx + 1] ?? null) : null;
      },
      patchProp: (el, key, _prev, next) => {
        el.props[key] = next;
      },
    });

    return {
      renderer,
      makeNode,
      drawImage,
      setTransform,
      clearRect,
      getBoundingClientRect,
      resizeListeners,
      get observedMain() {
        return observedMain;
      },
      pendingRafCount: () => rafCallbacks.size,
      flushRaf: (now: number) => {
        const queued = [...rafCallbacks.entries()];
        rafCallbacks.clear();
        for (const [, cb] of queued) cb(now);
      },
      setAllowOffscreenCtx: (allow: boolean) => {
        allowOffscreenCtx = allow;
      },
      setReducedMotion: (matches: boolean) => {
        for (const fn of [...reducedMotionListeners]) {
          fn({ matches } as MediaQueryListEvent);
        }
      },
      runIdle: () => {
        const cb = idleCb;
        idleCb = null;
        cb?.();
      },
    };
  }

  function mountStage(
    loader: (id: MotifId) => Promise<MotifStageTheme>,
    opts: { reducedMotion?: boolean; motif?: MotifId; allowOffscreenCtx?: boolean } = {},
  ) {
    const env = setupDomEnvironment(opts);
    const motif = ref<MotifId>(opts.motif ?? "christmas");
    const resolvedTheme = ref<"light" | "dark">("light");
    const Stage = compileMotifStage(loader);
    const root = env.makeNode("root");
    const app = env.renderer.createApp({
      setup: () => () =>
        h(Stage, {
          motif: motif.value,
          density: "balanced" as MotifDensity,
          resolvedTheme: resolvedTheme.value,
        }),
    });
    app.mount(root);
    activeUnmounts.push(() => app.unmount());

    const cornerHtml = () =>
      String(
        findNode(root, (node) => node.tag === "div" && "innerHTML" in node.props)?.props
          .innerHTML ?? "",
      );
    const canvasClass = () =>
      String(findNode(root, (node) => node.tag === "canvas")?.props.class ?? "");
    return {
      ...env,
      get observedMain() {
        return env.observedMain;
      },
      motif,
      resolvedTheme,
      cornerHtml,
      canvasClass,
      unmount: () => app.unmount(),
    };
  }

  it("renders a buffered pre-mount burst at the queued origin and cancels frames when reduced motion enables", async () => {
    vi.useFakeTimers();
    const loader = vi.fn(async (id: MotifId) => makeFakeTheme(id));

    emitMotifBurst({ x: 100, y: 60 });
    const stage = mountStage(loader, { motif: "christmas" });
    await flushMicrotasks();

    // Initial ambient paint renders 38 balanced desktop particles; clear counters before stepping burst rAF.
    expect(stage.drawImage).toHaveBeenCalledTimes(38);
    expect(stage.pendingRafCount()).toBe(1);
    stage.drawImage.mockClear();
    stage.setTransform.mockClear();

    stage.flushRaf(16);
    // 38 ambient + 14 burst particles rendered on the animated frame, with burst particles near (100, 60).
    expect(stage.drawImage).toHaveBeenCalledTimes(52);
    const hasOriginNearClick = stage.setTransform.mock.calls.some((call) => {
      const x = Number(call[4]);
      const y = Number(call[5]);
      return Math.abs(x - 100) < 10 && Math.abs(y - 60) < 10;
    });
    expect(hasOriginNearClick).toBe(true);
    expect(stage.pendingRafCount()).toBe(1);
    expect(stage.observedMain).toBe(true);
    expect(stage.resizeListeners.size).toBe(1);

    // Enabling reduced motion cancels scheduled frames/timers and detaches canvas listeners.
    stage.setReducedMotion(true);
    await nextTick();
    expect(stage.pendingRafCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(stage.observedMain).toBe(false);
    expect(stage.resizeListeners.size).toBe(0);
    expect(stage.canvasClass()).toContain("opacity-0");
  });

  it("retries after a failed theme load, clears obsolete visuals on motif switch, and ignores stale completions", async () => {
    const deferred: Array<{
      id: MotifId;
      resolve: (t: MotifStageTheme) => void;
      reject: (e: Error) => void;
    }> = [];
    const loader = vi.fn((id: MotifId) => {
      const { promise, resolve, reject } = Promise.withResolvers<MotifStageTheme>();
      deferred.push({ id, resolve, reject });
      return promise;
    });

    const stage = mountStage(loader, { motif: "christmas" });
    stage.runIdle();
    expect(loader).toHaveBeenCalledTimes(1);

    // Transient failure leaves visuals empty; a subsequent seal click retries cleanly.
    deferred[0]!.reject(new Error("chunk failed"));
    await flushMicrotasks();
    expect(stage.cornerHtml()).toBe("");

    emitMotifBurst({ x: 120, y: 80 });
    expect(loader).toHaveBeenCalledTimes(2);
    deferred[1]!.resolve(makeFakeTheme("christmas"));
    await flushMicrotasks();
    expect(stage.cornerHtml()).toContain('data-theme="christmas"');

    // Switching motif clears obsolete visuals immediately; failed replacement does not restore old theme.
    stage.motif.value = "spring-festival";
    await flushMicrotasks();
    expect(stage.cornerHtml()).toBe("");
    expect(loader).toHaveBeenLastCalledWith("spring-festival");

    deferred[2]!.reject(new Error("network offline"));
    await flushMicrotasks();
    expect(stage.cornerHtml()).toBe("");

    // Retry on click succeeds with the new motif.
    emitMotifBurst({ x: 140, y: 90 });
    expect(loader).toHaveBeenCalledTimes(4);
    deferred[3]!.resolve(makeFakeTheme("spring-festival"));
    await flushMicrotasks();
    expect(stage.cornerHtml()).toContain('data-theme="spring-festival"');

    // Rapid switch while a load is in flight ignores stale completion.
    stage.motif.value = "dragon-boat";
    await flushMicrotasks();
    stage.motif.value = "mid-autumn";
    await flushMicrotasks();
    expect(loader).toHaveBeenCalledTimes(6);

    deferred[4]!.resolve(makeFakeTheme("dragon-boat"));
    await flushMicrotasks();
    expect(stage.cornerHtml()).toBe("");

    deferred[5]!.resolve(makeFakeTheme("mid-autumn"));
    await flushMicrotasks();
    expect(stage.cornerHtml()).toContain('data-theme="mid-autumn"');
  });

  it("recovers from a failed outer MotifStage async import in PublicFrame on seal click and delivers the burst", async () => {
    const env = setupDomEnvironment();
    const themeLoader = vi.fn(async (id: MotifId) => makeFakeTheme(id));
    const Stage = compileMotifStage(themeLoader);
    let stageImports = 0;
    const motifRef = ref<MotifId | null>("christmas");
    const Frame = compilePublicFrame(() => {
      stageImports++;
      if (stageImports === 1) throw new Error("MotifStage chunk load failed");
      return Stage;
    }, motifRef);

    const ClientOnly = defineComponent({
      name: "ClientOnly",
      setup:
        (_, { slots }) =>
        () =>
          slots.default?.() ?? null,
    });
    const NuxtLink = defineComponent({
      name: "NuxtLink",
      setup:
        (_, { slots }) =>
        () =>
          h("a", null, slots.default?.()),
    });

    const root = env.makeNode("root");
    const app = env.renderer.createApp({ setup: () => () => h(Frame) });
    app.config.errorHandler = () => {};
    app.component("ClientOnly", ClientOnly);
    app.component("NuxtLink", NuxtLink);
    app.mount(root);
    activeUnmounts.push(() => app.unmount());

    await flushMicrotasks();
    expect(stageImports).toBe(1);
    expect(
      findNode(root, (node) => node.tag === "div" && "innerHTML" in node.props)?.props.innerHTML,
    ).toBeUndefined();

    // Clicking the seal retries the failed async MotifStage import and replays the buffered burst.
    emitMotifBurst({ x: 220, y: 75 });
    await flushMicrotasks();
    await flushMicrotasks();
    expect(stageImports).toBe(2);
    expect(themeLoader).toHaveBeenCalledWith("christmas");
    expect(
      String(
        findNode(root, (node) => node.tag === "div" && "innerHTML" in node.props)?.props
          .innerHTML ?? "",
      ),
    ).toContain('data-theme="christmas"');

    env.drawImage.mockClear();
    env.flushRaf(16);
    expect(env.drawImage).toHaveBeenCalledTimes(52);
  });

  it("stops the loop when sprite allocation fails and recovers on subsequent theme change", async () => {
    vi.useFakeTimers();
    const loader = vi.fn(async (id: MotifId) => makeFakeTheme(id));
    const stage = mountStage(loader, { allowOffscreenCtx: true });

    stage.runIdle();
    await flushMicrotasks();
    expect(stage.canvasClass()).toContain("opacity-100");
    expect(stage.drawImage).toHaveBeenCalledTimes(38);
    expect(stage.pendingRafCount()).toBe(1);

    // Offscreen context failure during theme switch stops the loop and clears the canvas.
    stage.setAllowOffscreenCtx(false);
    stage.clearRect.mockClear();
    stage.resolvedTheme.value = "dark";
    await flushMicrotasks();
    expect(stage.canvasClass()).toContain("opacity-0");
    expect(stage.pendingRafCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(stage.clearRect).toHaveBeenCalled();

    // Subsequent theme change with working offscreen canvas rebuilds particles and restarts the loop.
    stage.setAllowOffscreenCtx(true);
    stage.drawImage.mockClear();
    stage.resolvedTheme.value = "light";
    await flushMicrotasks();
    expect(stage.canvasClass()).toContain("opacity-100");
    expect(stage.drawImage).toHaveBeenCalledTimes(38);
    expect(stage.pendingRafCount()).toBe(1);

    // Initial mount with failing offscreen canvas also recovers on subsequent theme change.
    const coldStage = mountStage(loader, { allowOffscreenCtx: false });
    coldStage.runIdle();
    await flushMicrotasks();
    expect(coldStage.canvasClass()).toContain("opacity-0");
    expect(coldStage.pendingRafCount()).toBe(0);

    coldStage.setAllowOffscreenCtx(true);
    coldStage.drawImage.mockClear();
    coldStage.resolvedTheme.value = "dark";
    await flushMicrotasks();
    expect(coldStage.canvasClass()).toContain("opacity-100");
    expect(coldStage.drawImage).toHaveBeenCalledTimes(38);
    expect(coldStage.pendingRafCount()).toBe(1);
  });

  it("keeps canvas/observers idle under prefers-reduced-motion and still retries a failed static theme on seal click", async () => {
    let attempts = 0;
    const loader = vi.fn(async (id: MotifId) => {
      attempts++;
      if (attempts === 1) throw new Error("chunk failed");
      return makeFakeTheme(id);
    });
    const stage = mountStage(loader, { reducedMotion: true });

    stage.runIdle();
    await flushMicrotasks();
    expect(loader).toHaveBeenCalledTimes(1);
    expect(stage.cornerHtml()).toBe("");

    // Clicking the seal retries static theme loading without initializing canvas or bursts.
    emitMotifBurst({ x: 80, y: 40 });
    await flushMicrotasks();
    expect(loader).toHaveBeenCalledTimes(2);
    expect(stage.cornerHtml()).toContain('data-theme="christmas"');
    expect(stage.observedMain).toBe(false);
    expect(stage.resizeListeners.size).toBe(0);
    expect(stage.getBoundingClientRect).not.toHaveBeenCalled();
    expect(stage.drawImage).not.toHaveBeenCalled();
    expect(stage.pendingRafCount()).toBe(0);
  });
});
