import { MemoryCacheProvider, type PenriaHost, SetupError } from "@penria/core";
import {
  setupCompleteSchema,
  setupTestConnectionSchema,
  setupVerifyTokenSchema,
} from "@penria/schema";
import { getClientIp, jsonError, noStoreJson, parseJsonBody } from "./access";
import { getHost } from "./runtime";
import { detectRequestOrigin } from "./setup-guard";

const setupRateLimitCache = new MemoryCacheProvider(2048);
const RATE_WINDOW_MS = 10 * 60 * 1000;

async function checkSetupRateLimit(
  bucket: string,
  clientIp: string,
  limit: number,
  windowMs = RATE_WINDOW_MS,
): Promise<{ allowed: true } | { allowed: false; retryAfter: number }> {
  const key = `setup:${bucket}:${clientIp || "unknown"}`;
  const now = Date.now();
  const windowStart = now - windowMs;
  const timestamps = ((await setupRateLimitCache.get<number[]>(key)) ?? []).filter(
    (ts) => ts > windowStart,
  );
  if (timestamps.length >= limit) {
    const retryAfter = Math.max(1, Math.ceil((timestamps[0]! + windowMs - now) / 1000));
    return { allowed: false, retryAfter };
  }
  timestamps.push(now);
  await setupRateLimitCache.set(key, timestamps, windowMs);
  return { allowed: true };
}

function mapSetupError(error: unknown): Response {
  if (error instanceof SetupError) {
    const retryAfter =
      error.status === 429 && typeof error.details?.retryAfterSeconds === "number"
        ? error.details.retryAfterSeconds
        : undefined;
    return jsonError(
      error.code,
      error.status,
      error.message,
      error.details,
      retryAfter ? { "Retry-After": String(retryAfter) } : undefined,
    );
  }
  throw error;
}

export async function handleGetSetupState(request: Request): Promise<Response> {
  const host = await getHost();
  if (!host.isSetupRequired()) {
    return noStoreJson({ setupRequired: false });
  }
  const detectedBaseUrl = detectRequestOrigin(request, host.getConfig().server);
  return noStoreJson(host.getSetupState(detectedBaseUrl));
}

async function runSetupAction<T>(
  request: Request,
  config: {
    bucket: string;
    limit: number;
    rateLimitMessage: string;
    schema: Parameters<typeof parseJsonBody<T>>[1];
  },
  run: (host: PenriaHost, data: T) => Promise<Response> | Response,
): Promise<Response> {
  const host = await getHost();
  if (!host.isSetupRequired()) {
    return jsonError("setup_closed", 409, "Setup is already completed");
  }
  const limit = await checkSetupRateLimit(config.bucket, getClientIp(request), config.limit);
  if (!limit.allowed) {
    return jsonError(
      "rate_limited",
      429,
      config.rateLimitMessage,
      { retryAfter: limit.retryAfter, retryAfterSeconds: limit.retryAfter },
      { "Retry-After": String(limit.retryAfter) },
    );
  }
  const body = await parseJsonBody(request, config.schema);
  if (!body.ok) return body.response;
  try {
    return await run(host, body.data);
  } catch (error) {
    return mapSetupError(error);
  }
}

export function handleVerifySetupToken(request: Request): Promise<Response> {
  return runSetupAction(
    request,
    {
      bucket: "verify",
      limit: 20,
      rateLimitMessage: "Too many setup token attempts",
      schema: setupVerifyTokenSchema,
    },
    (host, data) => {
      host.verifySetupToken(data.token);
      return noStoreJson({ ok: true });
    },
  );
}

export function handleTestSetupConnection(request: Request): Promise<Response> {
  return runSetupAction(
    request,
    {
      bucket: "probe",
      limit: 30,
      rateLimitMessage: "Too many connection test requests",
      schema: setupTestConnectionSchema,
    },
    async (host, data) => noStoreJson(await host.testConnection(data)),
  );
}

export function handleCompleteSetup(request: Request): Promise<Response> {
  return runSetupAction(
    request,
    {
      bucket: "complete",
      limit: 10,
      rateLimitMessage: "Too many setup attempts",
      schema: setupCompleteSchema,
    },
    async (host, data) => {
      const detectedBaseUrl = detectRequestOrigin(request, host.getConfig().server);
      const { response, runtime } = await host.completeSetup(data, {
        fallbackBaseUrl: detectedBaseUrl,
      });
      const headers = new Headers({ "Cache-Control": "private, no-store" });
      let finalResponse = response;

      if (!response.reusedExisting && data.admin) {
        try {
          const signInRes = await runtime.auth.api.signInEmail({
            body: {
              email: data.admin.email,
              password: data.admin.password,
            },
            headers: request.headers,
            asResponse: true,
          });
          for (const cookie of signInRes.headers.getSetCookie()) {
            headers.append("Set-Cookie", cookie);
          }
          if (!signInRes.ok) {
            finalResponse = { ...response, nextAdminPath: "/admin/login" };
          }
        } catch {
          finalResponse = { ...response, nextAdminPath: "/admin/login" };
        }
      }

      return Response.json(finalResponse, { status: 200, headers });
    },
  );
}
