import { afterEach, describe, expect, it, vi } from "vitest";
import { effectScope } from "vue";
import { useLeaveConfirm } from "./useLeaveConfirm";

type RouteLeaveGuard = () => boolean | Promise<boolean>;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("useLeaveConfirm", () => {
  it("resolves true on confirmLeave, false on cancelLeave, and coalesces concurrent prompts", async () => {
    const scope = effectScope();
    const { confirmOpen, requestConfirm, confirmLeave, cancelLeave } = scope.run(() =>
      useLeaveConfirm(),
    )!;

    const p1 = requestConfirm();
    const p2 = requestConfirm();
    expect(p1).toBe(p2);
    expect(confirmOpen.value).toBe(true);

    confirmLeave();
    expect(confirmOpen.value).toBe(false);
    await expect(Promise.all([p1, p2])).resolves.toEqual([true, true]);

    const p3 = requestConfirm();
    cancelLeave();
    await expect(p3).resolves.toBe(false);
    scope.stop();
  });

  it("guards dirty route leaves via onBeforeRouteLeave and settles false on scope disposal", async () => {
    let guard: RouteLeaveGuard | undefined;
    vi.stubGlobal(
      "onBeforeRouteLeave",
      vi.fn((fn: RouteLeaveGuard) => {
        guard = fn;
      }),
    );

    let dirty = false;
    const scope = effectScope();
    const { confirmOpen, confirmLeave, cancelLeave } = scope.run(() =>
      useLeaveConfirm({ isDirty: () => dirty }),
    )!;

    expect(guard!()).toBe(true);
    expect(confirmOpen.value).toBe(false);

    dirty = true;
    const cancelled = Promise.resolve(guard!());
    cancelLeave();
    await expect(cancelled).resolves.toBe(false);

    const confirmed = Promise.resolve(guard!());
    confirmLeave();
    await expect(confirmed).resolves.toBe(true);

    const disposed = Promise.resolve(guard!());
    scope.stop();
    await expect(disposed).resolves.toBe(false);
  });
});
