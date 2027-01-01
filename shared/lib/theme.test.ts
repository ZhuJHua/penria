import { describe, expect, it } from "vitest";
import {
  DARK_MEDIA_QUERY,
  nextTheme,
  parseThemePreference,
  resolveTheme,
  THEME_BOOT_SCRIPT,
} from "./theme";

interface MockEl {
  tagName: string;
  type?: string;
  isContentEditable?: boolean;
  role?: string;
  getAttribute(name: string): string | null;
}

function makeEl(init: {
  tagName: string;
  type?: string;
  isContentEditable?: boolean;
  role?: string;
}): MockEl {
  return {
    ...init,
    getAttribute(name: string) {
      return name === "role" ? (init.role ?? null) : null;
    },
  };
}

function runBootScript(themePref = "system", systemDark = false) {
  const listeners = new Map<string, (event: { key?: string }) => void>();
  const classes = new Set<string>();
  const dataset: Record<string, string | undefined> = { themePref };
  const docStub: {
    documentElement: {
      dataset: Record<string, string | undefined>;
      classList: { toggle(name: string, force?: boolean): void };
    };
    activeElement: MockEl | null;
    addEventListener(type: string, fn: (event: { key?: string }) => void): void;
  } = {
    documentElement: {
      dataset,
      classList: {
        toggle(name: string, force?: boolean) {
          if (force) classes.add(name);
          else classes.delete(name);
        },
      },
    },
    activeElement: null,
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
  };

  const run = new Function("document", "matchMedia", THEME_BOOT_SCRIPT);
  run(docStub, (query: string) => ({ matches: query === DARK_MEDIA_QUERY && systemDark }));

  return {
    dataset,
    classes,
    setActive(el: MockEl | null) {
      docStub.activeElement = el;
    },
    pointerDown() {
      listeners.get("pointerdown")?.({});
    },
    keyDown(key: string) {
      listeners.get("keydown")?.({ key });
    },
  };
}

describe("theme helpers", () => {
  it("parses, resolves, and cycles theme preferences", () => {
    expect(parseThemePreference("dark")).toBe("dark");
    expect(parseThemePreference("invalid", "light")).toBe("light");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(nextTheme("system")).toBe("light");
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("system");
  });

  it("keeps data-pointer-focus while typing in editable inputs or spinbuttons until Tab", () => {
    const env = runBootScript("system", true);
    expect(env.dataset.theme).toBe("dark");
    expect(env.classes.has("dark")).toBe(true);

    // Typing in a text input, textarea, contenteditable, or date spinbutton keeps pointer-focus.
    for (const el of [
      makeEl({ tagName: "INPUT", type: "text" }),
      makeEl({ tagName: "INPUT", type: "search" }),
      makeEl({ tagName: "TEXTAREA" }),
      makeEl({ tagName: "DIV", isContentEditable: true }),
      makeEl({ tagName: "SPAN", role: "spinbutton" }),
    ]) {
      env.pointerDown();
      env.setActive(el);
      env.keyDown("a");
      expect(env.dataset.pointerFocus).toBe("");
      env.keyDown("ArrowUp");
      expect(env.dataset.pointerFocus).toBe("");
      env.keyDown("Tab");
      expect(env.dataset.pointerFocus).toBeUndefined();
    }

    // Non-text inputs and buttons clear pointer-focus on non-modifier keys.
    for (const el of [
      makeEl({ tagName: "BUTTON" }),
      makeEl({ tagName: "INPUT", type: "checkbox" }),
      makeEl({ tagName: "INPUT", type: "radio" }),
      makeEl({ tagName: "INPUT", type: "range" }),
      makeEl({ tagName: "INPUT", type: "button" }),
      makeEl({ tagName: "INPUT", type: "submit" }),
      makeEl({ tagName: "INPUT", type: "file" }),
    ]) {
      env.pointerDown();
      env.setActive(el);
      env.keyDown("Shift");
      expect(env.dataset.pointerFocus).toBe("");
      env.keyDown("ArrowDown");
      expect(env.dataset.pointerFocus).toBeUndefined();
    }
  });
});
