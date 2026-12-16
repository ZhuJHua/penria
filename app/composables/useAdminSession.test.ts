import { afterEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { AdminApiError } from "~/utils/admin-api";
import { useAdminSession } from "./useAdminSession";

vi.mock("~/utils/auth-client", () => ({ authClient: { signOut: vi.fn() } }));

afterEach(() => vi.unstubAllGlobals());

describe("useAdminSession", () => {
  it("tracks session expiry and detects 401 AdminApiError responses", () => {
    const state = new Map();
    vi.stubGlobal("useState", (key: string, init: () => unknown) => {
      if (!state.has(key)) state.set(key, ref(init()));
      return state.get(key);
    });

    const session = useAdminSession();
    expect(session.sessionExpired.value).toBe(false);

    expect(session.handleUnauthorized(new Error("boom"))).toBe(false);
    expect(session.handleUnauthorized(new AdminApiError(500, "err", "Server error"))).toBe(false);
    expect(session.sessionExpired.value).toBe(false);

    expect(session.handleUnauthorized(new AdminApiError(401, "unauthorized", "Expired"))).toBe(
      true,
    );
    expect(session.sessionExpired.value).toBe(true);

    session.clearSessionExpired();
    expect(session.sessionExpired.value).toBe(false);

    session.markSessionExpired();
    expect(session.sessionExpired.value).toBe(true);
  });
});
