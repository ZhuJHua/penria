import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import * as cva from "class-variance-authority";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as vue from "vue";
import { createRenderer, defineComponent, h, markRaw, nextTick } from "vue";
import { compileScript, parse } from "vue/compiler-sfc";
import * as floating from "~/utils/floating";
import * as uiUtils from "./utils";

interface FakeLeafNode {
  kind: "text" | "comment";
  parent: FakeElement | null;
  text: string;
}

type FakeNode = FakeElement | FakeLeafNode;

class FakeElement {
  readonly kind = "element" as const;
  readonly tag: string;
  parent: FakeElement | null = null;
  children: FakeNode[] = [];
  props: Record<string, unknown> = {};
  style: Record<string, string> = {};
  listeners = new Map<string, Set<(event: unknown) => void>>();
  text = "";
  rect = { left: 720, right: 760, top: 112, bottom: 148, width: 40, height: 36 };

  readonly focus = vi.fn(() => {
    activeElementRef.current = this;
  });

  constructor(tag: string) {
    this.tag = tag.toLowerCase();
    markRaw(this);
  }

  getBoundingClientRect() {
    return this.rect;
  }

  contains(node: FakeNode | null): boolean {
    let cur: FakeNode | null = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parent;
    }
    return false;
  }

  closest(selector: string): FakeElement | null {
    let cur: FakeElement | null = this;
    while (cur) {
      if (selector === "dialog[open]" && cur.tag === "dialog" && cur.props.open) {
        return cur;
      }
      cur = cur.parent;
    }
    return null;
  }

  dispatch(type: string, event: Record<string, unknown> = {}) {
    const payload = {
      target: this,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      ...event,
    };
    for (const listener of this.listeners.get(type.toLowerCase()) ?? []) {
      listener(payload);
    }
    return payload;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const found: FakeElement[] = [];
    const visit = (node: FakeElement) => {
      for (const child of node.children) {
        if (child.kind !== "element") continue;
        if (matchesSelector(child, selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

function matchesSelector(el: FakeElement, selector: string): boolean {
  if (selector === '[role="menu"]') return el.props.role === "menu";
  if (selector.startsWith('[role="menuitem"]')) {
    return (
      el.props.role === "menuitem" && el.props["aria-disabled"] !== "true" && !el.props.disabled
    );
  }
  return el.tag === selector.toLowerCase();
}

const activeElementRef: { current: FakeElement | null } = { current: null };
const bodyRef: { current: FakeElement } = { current: new FakeElement("body") };

const { createApp } = createRenderer<FakeNode, FakeElement>({
  createElement: (tag) => new FakeElement(tag),
  createText: (text) => ({ kind: "text", parent: null, text }),
  createComment: (text) => ({ kind: "comment", parent: null, text }),
  setText: (node, text) => {
    node.text = text;
  },
  setElementText: (el, text) => {
    for (const child of el.children) child.parent = null;
    el.children = [];
    el.text = text;
  },
  insert: (child, parent, anchor) => {
    if (child.parent) {
      const idx = child.parent.children.indexOf(child);
      if (idx !== -1) child.parent.children.splice(idx, 1);
    }
    child.parent = parent;
    const anchorIdx = anchor ? parent.children.indexOf(anchor) : -1;
    if (anchorIdx === -1) parent.children.push(child);
    else parent.children.splice(anchorIdx, 0, child);
  },
  remove: (child) => {
    if (!child.parent) return;
    const idx = child.parent.children.indexOf(child);
    if (idx !== -1) child.parent.children.splice(idx, 1);
    child.parent = null;
  },
  parentNode: (node) => node.parent,
  nextSibling: (node) => {
    if (!node.parent) return null;
    const idx = node.parent.children.indexOf(node);
    return idx === -1 ? null : (node.parent.children[idx + 1] ?? null);
  },
  querySelector: (selector) => (selector === "body" ? bodyRef.current : null),
  patchProp: (el, key, prevValue, nextValue) => {
    if (key.startsWith("on") && key.length > 2) {
      const eventName = key.slice(2).toLowerCase();
      let set = el.listeners.get(eventName);
      if (!set) {
        set = new Set();
        el.listeners.set(eventName, set);
      }
      if (typeof prevValue === "function") set.delete(prevValue as (event: unknown) => void);
      if (typeof nextValue === "function") set.add(nextValue as (event: unknown) => void);
      return;
    }
    if (nextValue === undefined || nextValue === null) {
      delete el.props[key];
    } else {
      el.props[key] = nextValue;
    }
  },
});

const StubIcon = defineComponent({
  name: "Icon",
  setup: () => () => h("span", { "data-icon": "" }),
});

let cachedComponent: vue.Component | null = null;

function loadActionMenu(): vue.Component {
  if (cachedComponent) return cachedComponent;
  const fullPath = resolve(import.meta.dirname, "ActionMenu.vue");
  const source = readFileSync(fullPath, "utf8");
  const { descriptor } = parse(source, { filename: fullPath });
  const compiled = compileScript(descriptor, {
    id: "ActionMenu.vue",
    inlineTemplate: true,
    fs: {
      fileExists: (file) => existsSync(resolve(dirname(fullPath), file)),
      readFile: (file) => readFileSync(resolve(dirname(fullPath), file), "utf8"),
    },
  });
  const transpiled = ts.transpileModule(compiled.content, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: `${fullPath}.ts`,
  });

  const mod: { exports: Record<string, unknown> } = { exports: {} };
  const localRequire = (specifier: string): unknown => {
    switch (specifier) {
      case "vue":
        return vue;
      case "class-variance-authority":
        return cva;
      case "lucide-vue-next":
        return { __esModule: true, MoreHorizontal: StubIcon };
      case "~/utils/floating":
        return floating;
      case "./utils":
        return uiUtils;
      case "./Button.vue":
        return { __esModule: true, buttonVariants: () => "" };
      case "./Icon.vue":
        return { __esModule: true, default: StubIcon };
      default:
        throw new Error(`Unexpected SFC import in ActionMenu test harness: ${specifier}`);
    }
  };

  const evaluator = new Function("require", "exports", "module", transpiled.outputText);
  evaluator(localRequire, mod.exports, mod);
  cachedComponent = mod.exports.default as vue.Component;
  return cachedComponent;
}

function setupTestEnv(headerHeight = 56) {
  bodyRef.current = new FakeElement("body");
  activeElementRef.current = null;
  const docListeners = new Map<string, Set<(event: unknown) => void>>();
  const winListeners = new Map<string, Set<(event: unknown) => void>>();

  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("getComputedStyle", () => ({
    getPropertyValue: (prop: string) => (prop === "--header-height" ? `${headerHeight}px` : ""),
  }));
  vi.stubGlobal("window", {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener(type: string, fn: (event: unknown) => void) {
      let set = winListeners.get(type);
      if (!set) {
        set = new Set();
        winListeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: (event: unknown) => void) {
      winListeners.get(type)?.delete(fn);
    },
  });
  vi.stubGlobal("document", {
    documentElement: new FakeElement("html"),
    get activeElement() {
      return activeElementRef.current;
    },
    addEventListener(type: string, fn: (event: unknown) => void) {
      let set = docListeners.get(type);
      if (!set) {
        set = new Set();
        docListeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: (event: unknown) => void) {
      docListeners.get(type)?.delete(fn);
    },
  });

  return {
    dispatchDocument(type: string, target: FakeElement) {
      for (const listener of docListeners.get(type) ?? []) {
        listener({ target });
      }
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  activeElementRef.current = null;
});

describe("ActionMenu.vue", () => {
  it("teleports to body above sticky editor toolbars, respects the sticky header, and keeps pointerdown inside the menu open", async () => {
    const { dispatchDocument } = setupTestEnv(56);
    const ActionMenu = loadActionMenu();
    const onDelete = vi.fn();

    const root = new FakeElement("div");
    const app = createApp({
      render: () =>
        h(ActionMenu, {
          label: "More actions",
          items: [
            { id: "withdraw", label: "Withdraw", onSelect: vi.fn() },
            { id: "delete", label: "Delete", tone: "error", onSelect: onDelete },
          ],
        }),
    });
    app.mount(root);
    await nextTick();

    const trigger = root.querySelector("button")!;
    // Simulate a scrolled trigger near the top so clamping exercises respectHeader.
    trigger.rect = { left: 720, right: 760, top: 8, bottom: 44, width: 40, height: 36 };
    trigger.dispatch("click");
    await nextTick();

    // Panel renders in body (not inside root) on the semantic popover layer above sticky toolbars.
    expect(root.querySelector('[role="menu"]')).toBeNull();
    const panel = bodyRef.current.querySelector('[role="menu"]');
    expect(panel).not.toBeNull();
    expect(String(panel!.props.class)).toContain("z-(--z-popover)");
    expect(Number.parseFloat(panel!.style.top ?? "0")).toBeGreaterThanOrEqual(64);

    // Pointerdown inside the teleported panel must not close the menu before click fires.
    const menuItems = panel!.querySelectorAll('[role="menuitem"]');
    expect(menuItems).toHaveLength(2);
    dispatchDocument("pointerdown", menuItems[1]!);
    await nextTick();
    expect(bodyRef.current.querySelector('[role="menu"]')).not.toBeNull();

    menuItems[1]!.dispatch("click");
    await nextTick();
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(bodyRef.current.querySelector('[role="menu"]')).toBeNull();
    expect(trigger.focus).toHaveBeenCalledTimes(1);

    // Reopen and verify clicking outside both trigger and panel closes the menu.
    trigger.dispatch("click");
    await nextTick();
    expect(bodyRef.current.querySelector('[role="menu"]')).not.toBeNull();
    dispatchDocument("pointerdown", new FakeElement("div"));
    await nextTick();
    expect(bodyRef.current.querySelector('[role="menu"]')).toBeNull();

    app.unmount();
  });

  it("teleports into an enclosing open dialog instead of body so items stay interactive in the top layer", async () => {
    setupTestEnv(56);
    const ActionMenu = loadActionMenu();

    const dialog = new FakeElement("dialog");
    dialog.props.open = true;
    const app = createApp({
      render: () =>
        h(ActionMenu, {
          label: "Dialog actions",
          items: [{ id: "edit", label: "Edit", onSelect: vi.fn() }],
        }),
    });
    app.mount(dialog);
    await nextTick();

    const trigger = dialog.querySelector("button")!;
    trigger.rect = { left: 200, right: 240, top: 8, bottom: 32, width: 40, height: 24 };
    trigger.dispatch("click");
    await nextTick();

    expect(bodyRef.current.querySelector('[role="menu"]')).toBeNull();
    const panel = dialog.querySelector('[role="menu"]');
    expect(panel).not.toBeNull();
    expect(panel!.parent).toBe(dialog);
    // Inside a modal dialog, header clamping is disabled so the menu stays anchored below the trigger.
    expect(Number.parseFloat(panel!.style.top ?? "0")).toBe(36);

    app.unmount();
  });
});
