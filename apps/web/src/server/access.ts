import { randomBytes } from "node:crypto";
import {
  CLIENT_IP_HEADER,
  isPenriaBearer,
  type PenriaRuntime,
  runWithPasswordRotationLock,
  verifyBearerApiKey,
} from "@penria/core";
import { getRuntime, withAuthCookies } from "./runtime";

interface SchemaParser<T> {
  safeParse(input: unknown):
    | { success: true; data: T }
    | {
        success: false;
        error: { issues: { path: readonly PropertyKey[]; message: string }[] };
      };
}

const VISITOR_COOKIE = "penria_visitor";
const VISITOR_TOKEN_PATTERN = /^[A-Za-z0-9_-]{24,128}$/;

export async function getAdmin(headers: Headers, options?: { disableRefresh?: boolean }) {
  const { auth } = await getRuntime();
  const session = await auth.api
    .getSession({
      headers,
      returnHeaders: true,
      ...(options?.disableRefresh ? { query: { disableRefresh: true } } : {}),
    })
    .then(withAuthCookies);
  return session?.user.role === "admin" ? session.user : null;
}

export async function requireAdmin(request: Request, options?: { disableRefresh?: boolean }) {
  const admin = await getAdmin(request.headers, options);
  if (!admin) {
    return {
      ok: false as const,
      response: new Response(null, {
        status: 401,
        headers: { "Cache-Control": "private, no-store" },
      }),
    };
  }
  return { ok: true as const, admin };
}

export async function withAdmin(
  request: Request,
  run: (ctx: {
    admin: NonNullable<Awaited<ReturnType<typeof getAdmin>>>;
    runtime: PenriaRuntime;
  }) => Promise<Response>,
  options?: { disableRefresh?: boolean },
): Promise<Response> {
  const auth = await requireAdmin(request, options);
  if (!auth.ok) return auth.response;
  return run({ admin: auth.admin, runtime: await getRuntime() });
}

export function getClientIp(request: Request): string {
  return request.headers.get(CLIENT_IP_HEADER)?.trim() ?? "";
}

export function readCookie(headers: Headers, name: string): string | null {
  const cookieHeader = headers.get("cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const value = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return null;
}

function getVisitorToken(headers: Headers): string | null {
  const raw = readCookie(headers, VISITOR_COOKIE);
  return raw && VISITOR_TOKEN_PATTERN.test(raw) ? raw : null;
}

export async function getOrCreateVisitorToken(
  headers: Headers,
): Promise<{ token: string; setCookie?: string }> {
  const existing = getVisitorToken(headers);
  if (existing) return { token: existing };
  const token = randomBytes(24).toString("base64url");
  const { config } = await getRuntime();
  const secure = config.server.baseUrl.startsWith("https://") ? "; Secure" : "";
  return {
    token,
    setCookie: `${VISITOR_COOKIE}=${token}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`,
  };
}

export function noStoreJson(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", ...extraHeaders },
  });
}

export function jsonError(
  code: string,
  status: number,
  message?: string,
  extra?: Record<string, unknown>,
  extraHeaders?: Record<string, string>,
): Response {
  return noStoreJson(
    { error: code, ...(message ? { message } : {}), ...extra },
    status,
    extraHeaders,
  );
}

export async function withPasswordRotationLock(
  userId: string,
  run: () => Promise<Response>,
): Promise<Response> {
  const result = await runWithPasswordRotationLock(userId, run);
  return result.ok
    ? result.value
    : jsonError("password_change_in_progress", 409, "Password change already in progress");
}

export async function parseJsonBody<T>(
  request: Request,
  schema: SchemaParser<T>,
  options?: { allowEmpty?: boolean },
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  let raw: unknown;
  try {
    const text = await request.text();
    raw = options?.allowEmpty && !text.trim() ? {} : JSON.parse(text);
  } catch {
    return { ok: false, response: jsonError("invalid_json", 400, "Invalid JSON request body") };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: jsonError("validation_error", 422, parsed.error.issues[0]?.message, {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.map(String).join("."),
          message: issue.message,
        })),
      }),
    };
  }
  return { ok: true, data: parsed.data };
}

type MediaAuthResult =
  | { ok: true; userId: string }
  | { ok: false; status: 401 | 403 }
  | { ok: false; status: 429; retryAfter: number };

export function authFailureResponse(auth: Exclude<MediaAuthResult, { ok: true }>): Response {
  const headers: Record<string, string> = { "Cache-Control": "private, no-store" };
  if (auth.status === 429) headers["Retry-After"] = String(auth.retryAfter);
  return new Response(null, { status: auth.status, headers });
}

export async function authenticateMedia(
  request: Request,
  permissions?: Record<string, string[]>,
): Promise<MediaAuthResult> {
  const { auth } = await getRuntime();
  const authorization = request.headers.get("authorization");

  // Pure Bearer callers (without Cookie) bypass CSRF and must never fall back to session auth.
  if (!request.headers.has("cookie") && isPenriaBearer(authorization)) {
    const verified = await verifyBearerApiKey(auth, authorization, permissions);
    return verified.ok ? { ok: true, userId: verified.key.referenceId } : verified;
  }

  const admin = await getAdmin(request.headers);
  if (admin) return { ok: true, userId: admin.id };

  if (authorization) {
    const verified = await verifyBearerApiKey(auth, authorization, permissions);
    return verified.ok ? { ok: true, userId: verified.key.referenceId } : verified;
  }

  return { ok: false, status: 401 };
}
