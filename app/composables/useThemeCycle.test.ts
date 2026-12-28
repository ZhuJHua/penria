import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useThemeCycle } from "./useThemeCycle";

const store = vi.hoisted(() => ({
  theme: "light",
  resolvedTheme: "light",
  systemDark: false,
  setTheme: vi.fn(),
}));

vi.mock("~/stores/site", () => ({ useSiteStore: () => store }));

const root = { dataset: {} as Record<string, string>, animate: vi.fn() };
const startViewTransition = vi.fn();
const click = {
  currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 20, height: 20 }) },
} as unknown as MouseEvent;

function stubReducedMotion(matches: boolean) {
  vi.stubGlobal("window", { innerWidth: 800, innerHeight: 600, matchMedia: () => ({ matches }) });
}

function deferReveal() {
  const finished = Promise.withResolvers<void>();
  startViewTransition.mockImplementationOnce((update: () => Promise<void>) => {
    void update();
    return { ready: Promise.resolve(), finished: finished.promise };
  });
  return finished;
}

const flush = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  root.dataset = {};
  store.theme = "light";
  vi.stubGlobal("document", { documentElement: root, startViewTransition });
  stubReducedMotion(false);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("useThemeCycle", () => {
  it("reveals a new palette and cleans up afterwards", async () => {
    const reveal = deferReveal();
    useThemeCycle()(click);
    await flush();
    expect(store.setTheme).toHaveBeenCalledWith("dark");
    expect(root.animate).toHaveBeenCalledOnce();
    expect(root.dataset).toHaveProperty("themeReveal");

    reveal.resolve();
    await flush();
    expect(root.dataset).not.toHaveProperty("themeReveal");
  });

  it("skips the reveal when the palette stays the same", () => {
    store.theme = "system";
    useThemeCycle()(click);
    expect(store.setTheme).toHaveBeenCalledWith("light");
    expect(startViewTransition).not.toHaveBeenCalled();
  });

  it("skips the reveal for reduced motion", () => {
    stubReducedMotion(true);
    useThemeCycle()(click);
    expect(store.setTheme).toHaveBeenCalledWith("dark");
    expect(startViewTransition).not.toHaveBeenCalled();
  });

  it("lets only the latest reveal clean up", async () => {
    const first = deferReveal();
    const second = deferReveal();
    const cycle = useThemeCycle();
    cycle(click);
    cycle(click);

    first.resolve();
    await flush();
    expect(root.dataset).toHaveProperty("themeReveal");

    second.resolve();
    await flush();
    expect(root.dataset).not.toHaveProperty("themeReveal");
  });
});
