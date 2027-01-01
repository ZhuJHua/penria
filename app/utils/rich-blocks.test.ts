import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "#shared/i18n";
import { enhanceRichBlocks, revealHashTarget } from "./rich-blocks";

function toDataAttr(prop: string): string {
  return `data-${prop.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)}`;
}

function toCamelKey(attr: string): string {
  return attr.slice(5).replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

class TestElement {
  readonly tagName: string;
  parentElement: TestElement | null = null;
  children: TestElement[] = [];
  textContent = "";
  innerHTML = "";
  type = "";
  min = "";
  max = "";
  step = "";
  value = "";
  alt = "";

  private readonly attrs = new Map<string, string>();
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();
  private readonly styles = new Map<string, string>();

  readonly style = {
    setProperty: (name: string, val: string) => {
      this.styles.set(name, val);
    },
    getPropertyValue: (name: string) => this.styles.get(name) ?? "",
  };

  readonly dataset: Record<string, string | undefined>;
  readonly focus = vi.fn();

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
    this.dataset = new Proxy({} as Record<string, string | undefined>, {
      get: (_, prop) => {
        if (typeof prop !== "string") return undefined;
        const val = this.attrs.get(toDataAttr(prop));
        return val === undefined ? undefined : val;
      },
      set: (_, prop, val) => {
        if (typeof prop !== "string") return false;
        if (val === undefined) this.attrs.delete(toDataAttr(prop));
        else this.attrs.set(toDataAttr(prop), String(val));
        return true;
      },
      deleteProperty: (_, prop) => {
        if (typeof prop === "string") this.attrs.delete(toDataAttr(prop));
        return true;
      },
      has: (_, prop) => typeof prop === "string" && this.attrs.has(toDataAttr(prop)),
      ownKeys: () =>
        [...this.attrs.keys()].filter((k) => k.startsWith("data-")).map((k) => toCamelKey(k)),
      getOwnPropertyDescriptor: (_, prop) => {
        if (typeof prop !== "string" || !this.attrs.has(toDataAttr(prop))) return undefined;
        return {
          configurable: true,
          enumerable: true,
          value: this.attrs.get(toDataAttr(prop)),
        };
      },
    });
  }

  get id(): string {
    return this.attrs.get("id") ?? "";
  }
  set id(val: string) {
    if (val) this.attrs.set("id", val);
    else this.attrs.delete("id");
  }

  get className(): string {
    return this.attrs.get("class") ?? "";
  }
  set className(val: string) {
    if (val) this.attrs.set("class", val);
    else this.attrs.delete("class");
  }

  get src(): string {
    return this.attrs.get("src") ?? "";
  }
  set src(val: string) {
    this.attrs.set("src", val);
  }

  get hidden(): boolean {
    return this.attrs.has("hidden");
  }
  set hidden(val: boolean) {
    if (val) this.attrs.set("hidden", "");
    else this.attrs.delete("hidden");
  }

  get tabIndex(): number {
    const raw = this.attrs.get("tabindex");
    return raw === undefined ? 0 : Number(raw);
  }
  set tabIndex(val: number) {
    this.attrs.set("tabindex", String(val));
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name.toLowerCase());
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name.toLowerCase()) ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name.toLowerCase(), String(value));
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name.toLowerCase());
  }

  append(...nodes: TestElement[]): void {
    for (const node of nodes) {
      node.remove();
      node.parentElement = this;
      this.children.push(node);
    }
  }

  remove(): void {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx !== -1) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }

  contains(other: TestElement | null): boolean {
    let cur: TestElement | null = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  closest(selector: string): TestElement | null {
    let cur: TestElement | null = this;
    while (cur) {
      if (matchesAtomicSelector(cur, selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selector: string): TestElement[] {
    const trimmed = selector.trim();
    if (trimmed.startsWith(":scope > ")) {
      const rest = trimmed.slice(":scope > ".length).trim();
      const spaceIdx = rest.indexOf(" ");
      if (spaceIdx === -1) {
        return this.children.filter((child) => matchesAtomicSelector(child, rest));
      }
      const directSel = rest.slice(0, spaceIdx).trim();
      const descendantSel = rest.slice(spaceIdx + 1).trim();
      const results: TestElement[] = [];
      for (const child of this.children) {
        if (matchesAtomicSelector(child, directSel)) {
          results.push(...child.querySelectorAll(descendantSel));
        }
      }
      return results;
    }

    const results: TestElement[] = [];
    const visit = (node: TestElement) => {
      for (const child of node.children) {
        if (matchesAtomicSelector(child, trimmed)) results.push(child);
        visit(child);
      }
    };
    visit(this);
    return results;
  }

  querySelector(selector: string): TestElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string, init: Record<string, unknown> = {}, bubbles = true) {
    const event = {
      type,
      target: this,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      ...init,
    };
    let cur: TestElement | null = this;
    while (cur) {
      for (const listener of [...(cur.listeners.get(type) ?? [])]) {
        listener(event);
      }
      cur = bubbles ? cur.parentElement : null;
    }
    return event;
  }
}

class TestDetailsElement extends TestElement {
  open = false;
  constructor() {
    super("details");
  }
}

class TestAudioElement extends TestElement {
  duration = Number.NaN;
  currentTime = 0;
  paused = true;
  ended = false;
  playbackRate = 1;

  constructor() {
    super("audio");
  }

  get controls(): boolean {
    return this.hasAttribute("controls");
  }
  set controls(val: boolean) {
    if (val) this.setAttribute("controls", "");
    else this.removeAttribute("controls");
  }

  readonly play = vi.fn(() => {
    this.paused = false;
    this.ended = false;
    this.dispatch("play", {}, false);
    return Promise.resolve();
  });

  readonly pause = vi.fn(() => {
    const wasPlaying = !this.paused;
    this.paused = true;
    if (wasPlaying) this.dispatch("pause", {}, false);
  });
}

function matchesAtomicSelector(el: TestElement, selector: string): boolean {
  if (selector.startsWith(".")) {
    const cls = selector.slice(1);
    return el.className.split(/\s+/).includes(cls);
  }
  if (selector.startsWith("[") && selector.endsWith("]")) {
    const inner = selector.slice(1, -1);
    const eqIdx = inner.indexOf("=");
    if (eqIdx === -1) return el.hasAttribute(inner);
    const name = inner.slice(0, eqIdx);
    const expected = inner.slice(eqIdx + 1).replace(/^["']|["']$/g, "");
    return el.getAttribute(name) === expected;
  }
  return el.tagName === selector.toUpperCase();
}

function createElement(tag: string): TestElement {
  const lower = tag.toLowerCase();
  if (lower === "details") return new TestDetailsElement();
  if (lower === "audio") return new TestAudioElement();
  return new TestElement(lower);
}

function buildSsrTabs(labels: string[]): TestElement {
  const container = createElement("div");
  container.className = "article-tabs";
  container.setAttribute("data-tabs", "");

  const bar = createElement("div");
  bar.className = "tabs-bar";
  const list = createElement("div");
  list.className = "tabs-list";
  list.setAttribute("role", "tablist");
  bar.append(list);
  container.append(bar);

  labels.forEach((label, i) => {
    const btn = createElement("button");
    btn.type = "button";
    btn.id = `penria-tab-1-${i}`;
    btn.className = "tab-btn";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", i === 0 ? "true" : "false");
    btn.setAttribute("aria-controls", `penria-tabpanel-1-${i}`);
    btn.setAttribute("data-tab-index", String(i));
    if (i > 0) btn.setAttribute("tabindex", "-1");
    btn.textContent = label;
    list.append(btn);

    const panel = createElement("section");
    panel.id = `penria-tabpanel-1-${i}`;
    panel.className = "tab-panel penria-prose";
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", `penria-tab-1-${i}`);
    panel.setAttribute("data-tab-panel", "");
    panel.setAttribute("data-tab-index", String(i));
    panel.setAttribute("data-tab-label", label);

    const fallbackLabel = createElement("div");
    fallbackLabel.className = "tab-fallback-label";
    fallbackLabel.textContent = label;
    const body = createElement("p");
    body.textContent = `Body ${i}`;
    panel.append(fallbackLabel, body);
    container.append(panel);
  });

  return container;
}

function buildSsrAudioCard(opts: {
  src: string;
  title?: string;
  artist?: string;
  cover?: string;
}): { card: TestElement; audio: TestAudioElement } {
  const card = createElement("figure");
  card.className = "audio-card";
  card.setAttribute("data-media", "audio");
  card.setAttribute("data-audio-player", "");
  if (opts.title) card.setAttribute("data-title", opts.title);
  if (opts.artist) card.setAttribute("data-artist", opts.artist);

  if (opts.cover) {
    const coverImg = createElement("img");
    coverImg.className = "audio-cover-img";
    coverImg.src = opts.cover;
    card.append(coverImg);
  }

  if (opts.title || opts.artist) {
    const meta = createElement("div");
    meta.className = "audio-fallback-meta";
    if (opts.title) {
      const titleSpan = createElement("span");
      titleSpan.className = "audio-title";
      titleSpan.textContent = opts.title;
      meta.append(titleSpan);
    }
    if (opts.artist) {
      const artistSpan = createElement("span");
      artistSpan.className = "audio-artist";
      artistSpan.textContent = opts.artist;
      meta.append(artistSpan);
    }
    card.append(meta);
  }

  const audio = new TestAudioElement();
  audio.controls = true;
  audio.setAttribute("preload", "metadata");
  audio.src = opts.src;
  card.append(audio);

  return { card, audio };
}

const documentElement = {
  lang: "en",
  dataset: {} as Record<string, string | undefined>,
};

beforeEach(() => {
  documentElement.lang = "en";
  documentElement.dataset = {};
  vi.stubGlobal("Element", TestElement);
  vi.stubGlobal("HTMLDetailsElement", TestDetailsElement);
  vi.stubGlobal("document", {
    documentElement,
    createElement,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("enhanceRichBlocks idempotent lifecycle", () => {
  it("mounts, interacts, disposes back to no-JS fallback, and remounts tabs cleanly", () => {
    const root = createElement("div");
    const tabs = buildSsrTabs(["Overview", "Details", "Notes"]);
    root.append(tabs);

    const buttons = tabs.querySelectorAll(".tab-btn");
    const panels = tabs.querySelectorAll("[data-tab-panel]");

    // Mount 1
    const stop = enhanceRichBlocks(root as unknown as HTMLElement, { getLocale: () => "en" });
    expect(tabs.hasAttribute("data-tabs-ready")).toBe(true);
    expect(panels.map((p) => p.hidden)).toEqual([false, true, true]);
    expect(buttons.map((b) => b.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
    expect(buttons.map((b) => b.tabIndex)).toEqual([0, -1, -1]);

    // Interact: click tab 1, then keyboard ArrowRight -> tab 2, End/Home wrap
    buttons[1]!.dispatch("click");
    expect(panels.map((p) => p.hidden)).toEqual([true, false, true]);
    expect(buttons[1]!.getAttribute("aria-selected")).toBe("true");

    documentElement.dataset.pointerFocus = "true";
    const keyRight = buttons[1]!.dispatch("keydown", { key: "ArrowRight" });
    expect(keyRight.defaultPrevented).toBe(true);
    expect(panels.map((p) => p.hidden)).toEqual([true, true, false]);
    expect(buttons[2]!.focus).toHaveBeenCalledTimes(1);
    expect(documentElement.dataset.pointerFocus).toBeUndefined();

    buttons[2]!.dispatch("keydown", { key: "ArrowRight" });
    expect(panels.map((p) => p.hidden)).toEqual([false, true, true]);

    buttons[0]!.dispatch("keydown", { key: "End" });
    expect(panels.map((p) => p.hidden)).toEqual([true, true, false]);

    // Dispose 1: reverts data-tabs-ready and un-hides all panels so no-JS fallback stays readable
    stop();
    expect(tabs.hasAttribute("data-tabs-ready")).toBe(false);
    expect(panels.map((p) => p.hidden)).toEqual([false, false, false]);
    expect(buttons.map((b) => b.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
    expect(buttons[0]!.hasAttribute("tabindex")).toBe(false);
    expect(buttons[1]!.getAttribute("tabindex")).toBe("-1");
    expect(tabs.querySelectorAll(".tab-fallback-label")).toHaveLength(3);

    // Interactions while disposed are inert (no leaked listeners)
    buttons[1]!.dispatch("click");
    buttons[0]!.dispatch("keydown", { key: "ArrowRight" });
    expect(panels.map((p) => p.hidden)).toEqual([false, false, false]);
    expect(buttons[1]!.getAttribute("aria-selected")).toBe("false");

    // Remount on exact same DOM subtree
    const stop2 = enhanceRichBlocks(root as unknown as HTMLElement, { getLocale: () => "zh-CN" });
    expect(tabs.hasAttribute("data-tabs-ready")).toBe(true);
    expect(panels.map((p) => p.hidden)).toEqual([false, true, true]);

    // Stale disposer from first mount must not tear down the active second mount
    stop();
    expect(tabs.hasAttribute("data-tabs-ready")).toBe(true);

    // Interact after remount (verifies single listener invocation, not double-stepped)
    buttons[2]!.focus.mockClear();
    buttons[1]!.focus.mockClear();
    buttons[0]!.dispatch("keydown", { key: "ArrowRight" });
    expect(panels.map((p) => p.hidden)).toEqual([true, false, true]);
    expect(buttons[1]!.focus).toHaveBeenCalledTimes(1);

    buttons[2]!.dispatch("click");
    expect(panels.map((p) => p.hidden)).toEqual([true, true, false]);

    // Dispose 2
    stop2();
    expect(tabs.hasAttribute("data-tabs-ready")).toBe(false);
    expect(panels.map((p) => p.hidden)).toEqual([false, false, false]);
  });

  it("mounts, interacts, disposes back to no-JS fallback, and remounts audio cards cleanly", () => {
    const root = createElement("div");
    const first = buildSsrAudioCard({
      src: "/media/nocturne.mp3",
      title: "Nocturne",
      artist: "Chopin",
      cover: "/media/cover.jpg",
    });
    const second = buildSsrAudioCard({
      src: "/media/prelude.mp3",
      title: "Prelude",
    });
    root.append(first.card, second.card);

    // Mount 1
    const stop = enhanceRichBlocks(root as unknown as HTMLElement, { getLocale: () => "en" });
    expect(first.card.hasAttribute("data-audio-ready")).toBe(true);
    expect(second.card.hasAttribute("data-audio-ready")).toBe(true);
    expect(first.audio.controls).toBe(false);
    expect(first.card.querySelectorAll(".audio-grid")).toHaveLength(1);
    expect(first.card.querySelector(".audio-cover-thumb")?.src).toBe("/media/cover.jpg");

    const playBtn1 = first.card.querySelector(".audio-play-btn")!;
    const rateBtn1 = first.card.querySelector(".audio-rate")!;
    const range1 = first.card.querySelector(".audio-range")!;
    const time1 = first.card.querySelector(".audio-time")!;
    const playBtn2 = second.card.querySelector(".audio-play-btn")!;

    expect(rateBtn1.getAttribute("aria-label")).toBe(t("en", "audioSpeed"));

    // Interact: metadata, play/pause mutual exclusion, playback rate, scrub seek
    first.audio.duration = 200;
    first.audio.currentTime = 50;
    first.audio.dispatch("loadedmetadata", {}, false);
    expect(time1.textContent).toBe("00:50 / 03:20");
    expect(range1.value).toBe("25");
    expect(range1.style.getPropertyValue("--audio-pct")).toBe("25%");

    playBtn1.dispatch("click");
    expect(first.audio.paused).toBe(false);
    expect(playBtn1.getAttribute("aria-pressed")).toBe("true");

    // Starting second card pauses first card
    playBtn2.dispatch("click");
    expect(second.audio.paused).toBe(false);
    expect(first.audio.paused).toBe(true);
    expect(playBtn1.getAttribute("aria-pressed")).toBe("false");

    rateBtn1.dispatch("click");
    expect(first.audio.playbackRate).toBe(1.25);
    expect(rateBtn1.textContent).toBe("1.25×");

    range1.value = "60";
    range1.dispatch("input", {}, false);
    expect(first.audio.currentTime).toBe(120);

    // Dispose 1: pauses active audio, removes injected .audio-grid & data-audio-ready, restores native <audio controls>
    stop();
    expect(second.audio.paused).toBe(true);
    expect(first.card.hasAttribute("data-audio-ready")).toBe(false);
    expect(second.card.hasAttribute("data-audio-ready")).toBe(false);
    expect(first.card.querySelectorAll(".audio-grid")).toHaveLength(0);
    expect(second.card.querySelectorAll(".audio-grid")).toHaveLength(0);
    expect(first.audio.controls).toBe(true);
    expect(second.audio.controls).toBe(true);
    expect(first.audio.playbackRate).toBe(1);
    expect(first.card.querySelector(".audio-cover-img")).not.toBeNull();
    expect(first.card.querySelector(".audio-fallback-meta")).not.toBeNull();

    // Audio events while disposed do not touch detached UI
    first.audio.currentTime = 10;
    first.audio.dispatch("timeupdate", {}, false);

    // Remount on exact same DOM subtree with updated locale
    const stop2 = enhanceRichBlocks(root as unknown as HTMLElement, { getLocale: () => "zh-CN" });
    expect(first.card.hasAttribute("data-audio-ready")).toBe(true);
    expect(first.audio.controls).toBe(false);
    expect(first.card.querySelectorAll(".audio-grid")).toHaveLength(1);
    expect(second.card.querySelectorAll(".audio-grid")).toHaveLength(1);

    // Stale disposer from first mount is a no-op
    stop();
    expect(first.card.hasAttribute("data-audio-ready")).toBe(true);
    expect(first.card.querySelectorAll(".audio-grid")).toHaveLength(1);

    const remountedPlay1 = first.card.querySelector(".audio-play-btn")!;
    const remountedRate1 = first.card.querySelector(".audio-rate")!;
    const remountedRange1 = first.card.querySelector(".audio-range")!;
    const remountedTime1 = first.card.querySelector(".audio-time")!;

    expect(remountedRate1.getAttribute("aria-label")).toBe(t("zh-CN", "audioSpeed"));
    expect(remountedTime1.textContent).toBe("00:10 / 03:20");

    // Rate cycling starts fresh at 1.0x -> 1.25x and increments once per click
    remountedRate1.dispatch("click");
    expect(first.audio.playbackRate).toBe(1.25);
    expect(remountedRate1.textContent).toBe("1.25×");

    remountedPlay1.dispatch("click");
    expect(first.audio.paused).toBe(false);
    expect(remountedPlay1.getAttribute("aria-pressed")).toBe("true");

    remountedRange1.value = "50";
    remountedRange1.dispatch("input", {}, false);
    expect(first.audio.currentTime).toBe(100);

    // Dispose 2
    stop2();
    expect(first.audio.paused).toBe(true);
    expect(first.card.hasAttribute("data-audio-ready")).toBe(false);
    expect(first.card.querySelectorAll(".audio-grid")).toHaveLength(0);
    expect(first.audio.controls).toBe(true);
    expect(first.audio.playbackRate).toBe(1);
  });

  it("reveals hash targets nested inside closed details and inactive tab panels", () => {
    const root = createElement("div");
    const details = new TestDetailsElement();
    const tabs = buildSsrTabs(["First", "Second"]);
    const heading = createElement("h3");
    heading.id = "deep-anchor";
    tabs.querySelectorAll("[data-tab-panel]")[1]!.append(heading);
    details.append(tabs);
    root.append(details);

    const stop = enhanceRichBlocks(root as unknown as HTMLElement);
    expect(details.open).toBe(false);
    expect(tabs.querySelectorAll("[data-tab-panel]")[1]!.hidden).toBe(true);

    const found = revealHashTarget(root as unknown as HTMLElement, "deep-anchor");
    expect(found).toBe(heading);
    expect(details.open).toBe(true);
    expect(tabs.querySelectorAll("[data-tab-panel]")[1]!.hidden).toBe(false);
    stop();
  });
});
