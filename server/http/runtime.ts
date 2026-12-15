import { AsyncLocalStorage } from "node:async_hooks";
import type { PenriaConfig } from "../../shared/schema";
import { createPenriaHost, type PenriaHost, type PenriaRuntime } from "../core";

interface ProcessState {
  host?: Promise<PenriaHost>;
  requests: Set<Promise<Response>>;
  closing?: Promise<void>;
  shutdown: () => Promise<void>;
}

declare global {
  var penria: ProcessState | undefined;
}

globalThis.penria ??= {
  requests: new Set(),
  shutdown: shutdownPenria,
};
const state = globalThis.penria;
const authCookies = new AsyncLocalStorage<string[]>();

export function withAuthCookies<T>({ headers, response }: { headers: Headers; response: T }): T {
  authCookies.getStore()?.push(...headers.getSetCookie());
  return response;
}

export async function duringRequest(next: () => Promise<Response>) {
  if (state.closing) return new Response(null, { status: 503 });
  const cookies: string[] = [];
  const request = authCookies.run(cookies, next);
  state.requests.add(request);
  try {
    const response = await request;
    for (const cookie of cookies) response.headers.append("Set-Cookie", cookie);
    return response;
  } finally {
    state.requests.delete(request);
  }
}

export function getHost(): Promise<PenriaHost> {
  state.host ??= createPenriaHost().catch((error) => {
    state.host = undefined;
    throw error;
  });
  return state.host;
}

function shutdownPenria(): Promise<void> {
  state.closing ??= (async () => {
    await Promise.allSettled(state.requests);
    await (await state.host)?.shutdown();
  })();
  return state.closing;
}

export async function getRuntime(): Promise<PenriaRuntime> {
  return (await getHost()).requireRuntime();
}

export async function getRuntimeIfReady(): Promise<PenriaRuntime | null> {
  return (await getHost()).getRuntime();
}

export async function getServerConfig(): Promise<PenriaConfig> {
  return (await getHost()).getConfig();
}
