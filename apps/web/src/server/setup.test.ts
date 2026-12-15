import { describe, expect, it, vi } from "vitest";
import { checkSetupWriteRequest } from "./setup-guard";

let mockSetupRequired = false;

vi.mock("@penria/schema", () => ({
  setupCompleteSchema: {},
  setupTestConnectionSchema: {},
  setupVerifyTokenSchema: {},
}));

vi.mock("@penria/core", () => ({
  MemoryCacheProvider: class {
    get() {
      return undefined;
    }
    set() {}
  },
  SetupError: class extends Error {
    constructor(
      readonly code: string,
      readonly status: number,
      message: string,
      readonly details?: Record<string, unknown>,
    ) {
      super(message);
    }
  },
}));

vi.mock("./access", () => ({
  detectRequestOrigin: () => "http://127.0.0.1:3000",
  getClientIp: () => "127.0.0.1",
  jsonError: (
    code: string,
    status: number,
    message?: string,
    extra?: Record<string, unknown>,
    extraHeaders?: Record<string, string>,
  ) =>
    Response.json(
      { error: code, ...(message ? { message } : {}), ...extra },
      { status, headers: { "Cache-Control": "private, no-store", ...extraHeaders } },
    ),
  noStoreJson: (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } }),
  parseJsonBody: async () => ({ ok: false, response: new Response(null, { status: 400 }) }),
}));

vi.mock("./runtime", () => ({
  getHost: async () => ({
    isSetupRequired: () => mockSetupRequired,
    getConfig: () => ({ server: { trustProxy: false, baseUrl: "https://blog.example.com" } }),
    getSetupState: () => ({ lockedByEnv: { baseUrl: false } }),
  }),
}));

import {
  handleCompleteSetup,
  handleGetSetupState,
  handleTestSetupConnection,
  handleVerifySetupToken,
} from "./setup";

describe("setupWriteCsrf / checkSetupWriteRequest & setup_closed precedence", () => {
  const activeHost = {
    isSetupRequired: () => false,
    getConfig: () => ({ server: { trustProxy: false, baseUrl: "https://blog.example.com" } }),
    getSetupState: () => ({ lockedByEnv: { baseUrl: false } }),
  };

  const setupHost = {
    isSetupRequired: () => true,
    getConfig: () => ({ server: { trustProxy: false, baseUrl: "http://localhost:3000" } }),
    getSetupState: () => ({ lockedByEnv: { baseUrl: false } }),
  };

  it("returns 409 setup_closed before origin checks when setup is already complete", async () => {
    const staleOriginReq = new Request("http://127.0.0.1:3000/api/setup/complete", {
      method: "POST",
      headers: {
        origin: "http://127.0.0.1:3000",
        "sec-fetch-site": "cross-site",
      },
    });
    const res = checkSetupWriteRequest(staleOriginReq, activeHost);
    expect(res).not.toBeNull();
    expect(res!.status).toBe(409);
    expect(await res!.json()).toMatchObject({ error: "setup_closed" });

    mockSetupRequired = false;
    const stateRes = await handleGetSetupState(
      new Request("http://127.0.0.1:3000/api/setup/state"),
    );
    expect(stateRes.status).toBe(200);
    expect(await stateRes.json()).toEqual({ setupRequired: false });
    for (const handler of [
      handleVerifySetupToken,
      handleTestSetupConnection,
      handleCompleteSetup,
    ]) {
      const handlerRes = await handler(
        new Request("http://127.0.0.1:3000/api/setup/complete", { method: "POST" }),
      );
      expect(handlerRes.status).toBe(409);
      expect(await handlerRes.json()).toMatchObject({ error: "setup_closed" });
    }
  });

  it("still enforces origin and sec-fetch-site while setup mode is open", async () => {
    const crossSiteReq = new Request("http://localhost:3000/api/setup/verify-token", {
      method: "POST",
      headers: {
        origin: "https://evil.example.com",
        "sec-fetch-site": "cross-site",
      },
    });
    const blocked = checkSetupWriteRequest(crossSiteReq, setupHost);
    expect(blocked).not.toBeNull();
    expect(blocked!.status).toBe(403);
    expect(await blocked!.json()).toMatchObject({ error: "forbidden_origin" });

    const validReq = new Request("http://127.0.0.1:3000/api/setup/verify-token", {
      method: "POST",
      headers: {
        origin: "http://127.0.0.1:3000",
        "sec-fetch-site": "same-origin",
      },
    });
    expect(checkSetupWriteRequest(validReq, setupHost)).toBeNull();
  });
});
