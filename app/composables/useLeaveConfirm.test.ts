import { afterEach, describe, expect, it, vi } from "vitest";
import { createRenderer, defineComponent, effectScope, isRef, watchEffect } from "vue";
import { useLeaveConfirm } from "./useLeaveConfirm";

type RouteLeaveGuard = () => boolean | Promise<boolean>;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("useLeaveConfirm", () => {
  it("resolves true on confirmLeave and false on cancelLeave across sequential prompts", async () => {
    const scope = effectScope();
    const controls = scope.run(() => useLeaveConfirm())!;

    expect(isRef(controls.confirmOpen)).toBe(true);
    expect(controls.confirmOpen.value).toBe(false);

    const observedStates: boolean[] = [];
    scope.run(() => {
      watchEffect(
        () => {
          observedStates.push(controls.confirmOpen.value);
        },
        { flush: "sync" },
      );
    });

    const first = controls.requestConfirm();
    expect(controls.confirmOpen.value).toBe(true);
    controls.confirmLeave();
    expect(controls.confirmOpen.value).toBe(false);
    await expect(first).resolves.toBe(true);

    // Trailing close after confirm is an idempotent no-op
    controls.cancelLeave();
    expect(controls.confirmOpen.value).toBe(false);

    const second = controls.requestConfirm();
    expect(controls.confirmOpen.value).toBe(true);
    controls.cancelLeave();
    expect(controls.confirmOpen.value).toBe(false);
    await expect(second).resolves.toBe(false);

    // External v-model dismissal (confirmOpen.value = false) also settles pending request cleanly
    const third = controls.requestConfirm();
    expect(controls.confirmOpen.value).toBe(true);
    controls.confirmOpen.value = false;
    await expect(third).resolves.toBe(false);

    expect(observedStates).toEqual([false, true, false, true, false, true, false]);
    scope.stop();
  });

  it("coalesces concurrent requestConfirm calls into a single shared confirmation", async () => {
    const scope = effectScope();
    const { confirmOpen, requestConfirm, confirmLeave, cancelLeave } = scope.run(() =>
      useLeaveConfirm(),
    )!;

    const p1 = requestConfirm();
    const p2 = requestConfirm();
    expect(p1).toBe(p2);
    expect(confirmOpen.value).toBe(true);

    confirmLeave();
    await expect(Promise.all([p1, p2])).resolves.toEqual([true, true]);
    expect(confirmOpen.value).toBe(false);

    // Subsequent call after settlement opens a fresh prompt
    const p3 = requestConfirm();
    expect(p3).not.toBe(p1);
    cancelLeave();
    await expect(p3).resolves.toBe(false);
    scope.stop();
  });

  it("integrates with onBeforeRouteLeave when isDirty is supplied and cleans up on scope disposal", async () => {
    let registeredGuard: RouteLeaveGuard | undefined;
    const onBeforeRouteLeaveMock = vi.fn((guard: RouteLeaveGuard) => {
      registeredGuard = guard;
    });
    vi.stubGlobal("onBeforeRouteLeave", onBeforeRouteLeaveMock);

    // Without isDirty, route leave guard is not registered
    const plainScope = effectScope();
    plainScope.run(() => useLeaveConfirm());
    expect(onBeforeRouteLeaveMock).not.toHaveBeenCalled();
    plainScope.stop();

    let dirty = false;
    const scope = effectScope();
    const { confirmOpen, confirmLeave, cancelLeave } = scope.run(() =>
      useLeaveConfirm({ isDirty: () => dirty }),
    )!;

    expect(onBeforeRouteLeaveMock).toHaveBeenCalledOnce();
    expect(registeredGuard).toBeTypeOf("function");

    // Clean state allows navigation synchronously without opening modal
    expect(registeredGuard!()).toBe(true);
    expect(confirmOpen.value).toBe(false);

    // Dirty state pauses navigation and cancels when user cancels
    dirty = true;
    const blockedAttempt = Promise.resolve(registeredGuard!());
    expect(confirmOpen.value).toBe(true);
    cancelLeave();
    await expect(blockedAttempt).resolves.toBe(false);
    expect(confirmOpen.value).toBe(false);

    // Dirty state allows navigation when user confirms
    const allowedAttempt = Promise.resolve(registeredGuard!());
    expect(confirmOpen.value).toBe(true);
    confirmLeave();
    await expect(allowedAttempt).resolves.toBe(true);
    expect(confirmOpen.value).toBe(false);

    // Unmounting / scope disposal resolves any pending confirmation as false
    const pendingOnUnmount = Promise.resolve(registeredGuard!());
    expect(confirmOpen.value).toBe(true);
    scope.stop();
    expect(confirmOpen.value).toBe(false);
    await expect(pendingOnUnmount).resolves.toBe(false);
  });

  it("cleans up pending confirmation when a mounted Vue component unmounts", async () => {
    interface Node {
      parent: Node | null;
      children: Node[];
    }
    const makeNode = (): Node => ({ parent: null, children: [] });
    const { createApp } = createRenderer<Node, Node>({
      createElement: makeNode,
      createText: makeNode,
      createComment: makeNode,
      setText: () => {},
      setElementText: () => {},
      insert: (child, parent) => {
        child.parent = parent;
        parent.children.push(child);
      },
      remove: (child) => {
        if (!child.parent) return;
        const idx = child.parent.children.indexOf(child);
        if (idx !== -1) child.parent.children.splice(idx, 1);
        child.parent = null;
      },
      parentNode: (node) => node.parent,
      nextSibling: () => null,
      patchProp: () => {},
    });

    let exposed!: ReturnType<typeof useLeaveConfirm>;
    const Host = defineComponent({
      setup() {
        exposed = useLeaveConfirm();
        return () => null;
      },
    });

    const app = createApp(Host);
    app.mount(makeNode());

    const pending = exposed.requestConfirm();
    expect(exposed.confirmOpen.value).toBe(true);

    app.unmount();
    expect(exposed.confirmOpen.value).toBe(false);
    await expect(pending).resolves.toBe(false);
  });
});
