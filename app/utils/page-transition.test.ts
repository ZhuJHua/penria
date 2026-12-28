import { describe, expect, it } from "vitest";
import {
  afterPageTransition,
  beginPageTransition,
  endPageTransition,
  isPageTransitionActive,
  isSupersededNavigation,
  markSupersededNavigation,
  whenPageTransitionIdle,
} from "./page-transition";

describe("transition lifecycle helpers", () => {
  it("tracks superseded navigations without mutating route meta", () => {
    const route = { path: "/posts/a" };
    expect(isSupersededNavigation(route)).toBe(false);
    markSupersededNavigation(route);
    expect(isSupersededNavigation(route)).toBe(true);
  });

  it("ignores stale transition tokens and resolves when the latest transition ends", async () => {
    expect(isPageTransitionActive()).toBe(false);
    const first = beginPageTransition();
    const second = beginPageTransition();
    expect(isPageTransitionActive()).toBe(true);

    let resolved = false;
    const wait = whenPageTransitionIdle().then(() => {
      resolved = true;
    });

    endPageTransition(first);
    await Promise.resolve();
    expect(isPageTransitionActive()).toBe(true);
    expect(resolved).toBe(false);

    endPageTransition(second);
    await wait;
    expect(isPageTransitionActive()).toBe(false);
    expect(resolved).toBe(true);
  });

  it("runs deferred tasks immediately when idle, and past back-to-back transitions", async () => {
    const runs: string[] = [];
    afterPageTransition(() => runs.push("idle"));
    expect(runs).toEqual(["idle"]);

    const first = beginPageTransition();
    afterPageTransition(() => runs.push("deferred"));
    endPageTransition(first);
    const second = beginPageTransition();
    await new Promise((resolve) => setTimeout(resolve));
    expect(runs).toEqual(["idle"]);

    endPageTransition(second);
    await new Promise((resolve) => setTimeout(resolve));
    expect(runs).toEqual(["idle", "deferred"]);
  });
});
