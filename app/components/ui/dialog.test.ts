import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import * as cva from "class-variance-authority";
import * as pinia from "pinia";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as vue from "vue";
import { createRenderer, defineComponent, h, markRaw, nextTick, ref } from "vue";
import { compileScript, parse } from "vue/compiler-sfc";
import * as sharedI18n from "#shared/i18n";
import * as siteStore from "~/stores/site";
import * as format from "~/utils/format";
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
  listeners = new Map<string, Set<(event: unknown) => void>>();
  text = "";
  open = false;
  isConnected = false;

  readonly showModal = vi.fn(() => {
    this.open = true;
  });

  readonly close = vi.fn(() => {
    this.open = false;
  });

  readonly focus = vi.fn(() => {
    activeElementRef.current = this;
  });

  constructor(tag: string) {
    this.tag = tag.toLowerCase();
    markRaw(this);
  }

  getBoundingClientRect() {
    return { left: 100, right: 500, top: 100, bottom: 400 };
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

  querySelector(selector: string): FakeElement | null {
    const parts = selector.split(",").map((part) => part.trim());
    const visit = (node: FakeElement): FakeElement | null => {
      for (const child of node.children) {
        if (child.kind !== "element") continue;
        if (parts.some((part) => matchesSimpleSelector(child, part))) return child;
        const nested = visit(child);
        if (nested) return nested;
      }
      return null;
    };
    return visit(this);
  }
}

const activeElementRef: { current: FakeElement | null } = { current: null };

function matchesSimpleSelector(el: FakeElement, selector: string): boolean {
  if (selector.startsWith("[") && selector.endsWith("]")) {
    const attr = selector.slice(1, -1);
    return attr in el.props && el.props[attr] !== undefined && el.props[attr] !== false;
  }
  if (selector.startsWith("button")) {
    return el.tag === "button" && !el.props.disabled;
  }
  if (selector.startsWith("input")) {
    return el.tag === "input" && el.props.type !== "hidden" && !el.props.disabled;
  }
  if (selector.startsWith("a[href]")) {
    return el.tag === "a" && Boolean(el.props.href);
  }
  return el.tag === selector.toLowerCase();
}

function setConnected(node: FakeNode, connected: boolean) {
  if (node.kind !== "element") return;
  node.isConnected = connected;
  for (const child of node.children) {
    setConnected(child, connected);
  }
}

const { createApp: createRendererApp } = createRenderer<FakeNode, FakeElement>({
  createElement: (tag) => new FakeElement(tag),
  createText: (text) => ({ kind: "text", parent: null, text }),
  createComment: (text) => ({ kind: "comment", parent: null, text }),
  setText: (node, text) => {
    node.text = text;
  },
  setElementText: (el, text) => {
    for (const child of el.children) {
      child.parent = null;
      setConnected(child, false);
    }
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
    if (anchorIdx === -1) {
      parent.children.push(child);
    } else {
      parent.children.splice(anchorIdx, 0, child);
    }
    setConnected(child, parent.isConnected);
  },
  remove: (child) => {
    if (!child.parent) return;
    const idx = child.parent.children.indexOf(child);
    if (idx !== -1) child.parent.children.splice(idx, 1);
    child.parent = null;
    setConnected(child, false);
  },
  parentNode: (node) => node.parent,
  nextSibling: (node) => {
    if (!node.parent) return null;
    const idx = node.parent.children.indexOf(node);
    return idx === -1 ? null : (node.parent.children[idx + 1] ?? null);
  },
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

const StubButton = defineComponent({
  name: "Button",
  props: {
    variant: String,
    tone: String,
    disabled: Boolean,
  },
  setup(props, { attrs, slots }) {
    return () => h("button", { ...attrs, disabled: props.disabled }, slots.default?.());
  },
});

const StubIcon = defineComponent({
  name: "Icon",
  setup: () => () => h("span", { "data-icon": "" }),
});

const StubFeedbackNote = defineComponent({
  name: "FeedbackNote",
  props: { tone: String },
  setup:
    (_, { slots }) =>
    () =>
      h("div", { "data-feedback-note": "" }, slots.default?.()),
});

const sfcCache = new Map<string, vue.Component>();

function loadSfc(filename: string): vue.Component {
  const fullPath = resolve(import.meta.dirname, filename);
  const cached = sfcCache.get(fullPath);
  if (cached) return cached;

  const source = readFileSync(fullPath, "utf8");
  const { descriptor } = parse(source, { filename: fullPath });
  const compiled = compileScript(descriptor, {
    id: filename,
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
      case "pinia":
        return pinia;
      case "class-variance-authority":
        return cva;
      case "lucide-vue-next":
        return { __esModule: true, X: StubIcon };
      case "#shared/i18n":
        return sharedI18n;
      case "~/stores/site":
        return siteStore;
      case "~/utils/format":
        return format;
      case "./utils":
        return uiUtils;
      case "./Button.vue":
        return { __esModule: true, default: StubButton, buttonVariants: () => "" };
      case "./Icon.vue":
        return { __esModule: true, default: StubIcon };
      case "./FeedbackNote.vue":
        return { __esModule: true, default: StubFeedbackNote };
      case "./Dialog.vue":
        return { __esModule: true, default: loadSfc("Dialog.vue") };
      default:
        throw new Error(`Unexpected SFC import in test harness: ${specifier}`);
    }
  };

  const evaluator = new Function("require", "exports", "module", transpiled.outputText);
  evaluator(localRequire, mod.exports, mod);
  const component = mod.exports.default as vue.Component;
  sfcCache.set(fullPath, component);
  return component;
}

let activePinia: pinia.Pinia | null = null;

function createApp(...args: Parameters<typeof createRendererApp>) {
  const app = createRendererApp(...args);
  const instance = activePinia ?? pinia.createPinia();
  pinia.setActivePinia(instance);
  app.use(instance);
  return app;
}

function setupTestEnv() {
  activePinia = pinia.createPinia();
  pinia.setActivePinia(activePinia);
  activeElementRef.current = null;
  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("document", {
    get activeElement() {
      return activeElementRef.current;
    },
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  activeElementRef.current = null;
  activePinia = null;
});

describe("Dialog.vue", () => {
  it.each([false, true])(
    "clears the body without transition events (reduced motion: %s)",
    async (reduced) => {
      setupTestEnv();
      vi.useFakeTimers();
      vi.stubGlobal("window", { matchMedia: () => ({ matches: reduced }) });
      const Dialog = loadSfc("Dialog.vue");
      const open = ref(true);
      const root = new FakeElement("div");
      const app = createApp({
        render: () =>
          h(Dialog, {
            open: open.value,
            title: "Preview",
            size: "wide",
            feedback: { tone: "info", message: "Preview ready" },
          }),
      });
      app.mount(root);
      await nextTick();
      const dialog = root.querySelector("dialog")!;
      expect(dialog.props.class).toContain("740px");
      expect(dialog.querySelector("[role]")?.props.role).toBe("status");
      open.value = false;
      await nextTick();
      expect(Boolean(dialog.querySelector("[data-dialog-body]"))).toBe(!reduced);
      vi.advanceTimersByTime(200);
      await nextTick();
      expect(dialog.querySelector("[data-dialog-body]")).toBeNull();
      app.unmount();
    },
  );

  it("invokes showModal() when mounted with open: true, closes on false, and reopens on true", async () => {
    setupTestEnv();
    const Dialog = loadSfc("Dialog.vue");

    const trigger = new FakeElement("button");
    trigger.isConnected = true;
    activeElementRef.current = trigger;

    const open = ref(true);
    const root = new FakeElement("div");
    root.isConnected = true;

    const app = createApp({
      setup() {
        return () =>
          h(
            Dialog,
            { open: open.value, title: "Draft preview" },
            { default: () => h("button", { "data-body-action": "" }, "Preview action") },
          );
      },
    });
    app.mount(root);
    await nextTick();
    await nextTick();

    const dialog = root.querySelector("dialog");
    expect(dialog).not.toBeNull();
    expect(dialog!.showModal).toHaveBeenCalledTimes(1);
    expect(dialog!.open).toBe(true);

    const bodyAction = dialog!.querySelector("[data-body-action]");
    expect(bodyAction?.focus).toHaveBeenCalledTimes(1);

    // Closing invokes close() and restores focus to the trigger element.
    open.value = false;
    await nextTick();
    await nextTick();
    expect(dialog!.close).toHaveBeenCalledTimes(1);
    expect(dialog!.open).toBe(false);
    expect(trigger.focus).toHaveBeenCalledTimes(1);
    expect(dialog!.querySelector("[data-body-action]")).toBe(bodyAction);

    // Reopening invokes showModal() again.
    open.value = true;
    await nextTick();
    await nextTick();
    expect(dialog!.showModal).toHaveBeenCalledTimes(2);
    expect(dialog!.open).toBe(true);

    dialog!.dispatch("transitionend", { propertyName: "opacity" });
    await nextTick();
    expect(dialog!.querySelector("[data-body-action]")).toBe(bodyAction);

    open.value = false;
    await nextTick();
    dialog!.dispatch("transitionend", { propertyName: "opacity" });
    await nextTick();
    expect(dialog!.querySelector("[data-body-action]")).toBeNull();
    app.unmount();
    expect(dialog!.close).toHaveBeenCalledTimes(2);
  });
});

describe("ConfirmDialog.vue", () => {
  it("allows dismissal when dismissible is omitted and busy is false, blocks when busy is true, and honors explicit dismissible", async () => {
    setupTestEnv();
    const ConfirmDialog = loadSfc("ConfirmDialog.vue");

    const busy = ref(false);
    const dismissible = ref<boolean | undefined>(undefined);
    const onClose = vi.fn();

    const root = new FakeElement("div");
    root.isConnected = true;

    const app = createApp({
      setup() {
        return () => {
          const props: Record<string, unknown> = {
            open: true,
            title: "Delete post",
            message: "Are you sure?",
            feedback: { tone: "error", message: "Delete failed" },
            busy: busy.value,
            onClose,
          };
          if (dismissible.value !== undefined) {
            props.dismissible = dismissible.value;
          }
          return h(ConfirmDialog, props);
        };
      },
    });
    app.mount(root);
    await nextTick();
    await nextTick();

    const dialog = root.querySelector("dialog")!;
    expect(dialog.querySelector("[role]")?.props.role).toBe("alert");
    const closeBtn = dialog.querySelector("[data-dialog-close]")!;

    // Case 1: dismissible omitted, busy: false -> dismissible is true.
    expect(closeBtn.props.disabled).toBe(false);
    closeBtn.dispatch("click");
    dialog.dispatch("cancel");
    dialog.dispatch("pointerdown", { clientX: 10, clientY: 10 });
    expect(onClose).toHaveBeenCalledTimes(3);

    // Case 2: dismissible omitted, busy: true -> dismissible is false.
    onClose.mockClear();
    busy.value = true;
    await nextTick();
    expect(closeBtn.props.disabled).toBe(true);
    closeBtn.dispatch("click");
    dialog.dispatch("cancel");
    dialog.dispatch("pointerdown", { clientX: 10, clientY: 10 });
    expect(onClose).not.toHaveBeenCalled();

    // Case 3: explicit dismissible: false while busy: false -> blocks dismissal.
    busy.value = false;
    dismissible.value = false;
    await nextTick();
    expect(closeBtn.props.disabled).toBe(true);
    closeBtn.dispatch("click");
    dialog.dispatch("cancel");
    dialog.dispatch("pointerdown", { clientX: 10, clientY: 10 });
    expect(onClose).not.toHaveBeenCalled();

    // Case 4: explicit dismissible: true while busy: true -> allows dismissal.
    busy.value = true;
    dismissible.value = true;
    await nextTick();
    expect(closeBtn.props.disabled).toBe(false);
    closeBtn.dispatch("click");
    dialog.dispatch("cancel");
    dialog.dispatch("pointerdown", { clientX: 10, clientY: 10 });
    expect(onClose).toHaveBeenCalledTimes(3);

    app.unmount();
  });
});
