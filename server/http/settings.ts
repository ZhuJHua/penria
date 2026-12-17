import type {
  AdminSecurityOverview,
  AdminSessionsResponse,
  AdminSettingsResponse,
} from "../../shared/contracts";
import { changePasswordSchema, updateSiteSettingsSchema } from "../../shared/schema";
import { CLIENT_IP_HEADER } from "../core";
import {
  jsonError,
  noStoreJson,
  parseJsonBody,
  withAdmin,
  withPasswordRotationLock,
} from "./access";
import { withAuthCookies } from "./runtime";

export function handleAdminGetSettings(request: Request): Promise<Response> {
  return withAdmin(request, async ({ runtime }) =>
    noStoreJson({
      settings: await runtime.settings.get(),
      locked: runtime.config.site.locked,
    } satisfies AdminSettingsResponse),
  );
}

export function handleAdminUpdateSettings(request: Request): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const body = await parseJsonBody(request, updateSiteSettingsSchema);
    if (!body.ok) return body.response;
    return noStoreJson({
      settings: await runtime.settings.update(body.data),
      locked: runtime.config.site.locked,
    } satisfies AdminSettingsResponse);
  });
}

export function handleAdminChangePassword(request: Request): Promise<Response> {
  return withAdmin(
    request,
    async ({ admin, runtime }) => {
      const body = await parseJsonBody(request, changePasswordSchema);
      if (!body.ok) return body.response;
      if (body.data.currentPassword === body.data.newPassword) {
        return jsonError("same_password", 400, "New password must differ from current password");
      }
      return withPasswordRotationLock(admin.id, async () => {
        const forwardHeaders = new Headers({ "content-type": "application/json" });
        for (const name of ["cookie", "origin", "referer", CLIENT_IP_HEADER]) {
          const value = request.headers.get(name);
          if (value) forwardHeaders.set(name, value);
        }
        const upstream = await runtime.auth.handler(
          new Request(new URL("/api/auth/change-password", request.url), {
            method: "POST",
            headers: forwardHeaders,
            body: JSON.stringify({
              currentPassword: body.data.currentPassword,
              newPassword: body.data.newPassword,
              revokeOtherSessions: body.data.revokeOtherSessions,
            }),
          }),
        );

        const headers = new Headers({ "Cache-Control": "private, no-store" });
        for (const cookie of upstream.headers.getSetCookie()) {
          headers.append("Set-Cookie", cookie);
        }
        const retryAfter =
          upstream.headers.get("retry-after") ?? upstream.headers.get("x-retry-after");
        if (retryAfter) headers.set("Retry-After", retryAfter);

        if (upstream.ok) {
          return Response.json({ ok: true }, { status: 200, headers });
        }
        if (upstream.status === 429) {
          return Response.json(
            { error: "rate_limited", message: "Too many password change attempts" },
            { status: 429, headers },
          );
        }
        if (upstream.status === 403) {
          return Response.json(
            { error: "forbidden", message: "Forbidden" },
            { status: 403, headers },
          );
        }
        return Response.json(
          { error: "invalid_password", message: "Current password is incorrect" },
          { status: upstream.status, headers },
        );
      });
    },
    { disableRefresh: true },
  );
}

export function handleAdminListSessions(request: Request): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const current = await runtime.auth.api
      .getSession({ returnHeaders: true, headers: request.headers })
      .then(withAuthCookies);
    let sessions: Awaited<ReturnType<typeof runtime.auth.api.listSessions>>;
    try {
      sessions = await runtime.auth.api
        .listSessions({ returnHeaders: true, headers: request.headers })
        .then(withAuthCookies);
    } catch (error) {
      const err = error as { statusCode?: number; status?: string; body?: { code?: string } };
      if (
        err?.statusCode === 403 ||
        err?.status === "FORBIDDEN" ||
        err?.body?.code === "FRESH_SESSION_REQUIRED"
      ) {
        return jsonError(
          "fresh_session_required",
          403,
          "Sign in again within 24 hours to view active sessions",
        );
      }
      throw error;
    }
    const currentId = current?.session.id ?? null;
    return noStoreJson({
      currentSessionId: currentId,
      sessions: sessions.map((s) => ({
        id: s.id,
        current: s.id === currentId,
        userAgent: s.userAgent ?? null,
        createdAt: new Date(s.createdAt).toISOString(),
        expiresAt: new Date(s.expiresAt).toISOString(),
      })),
    } satisfies AdminSessionsResponse);
  });
}

export function handleAdminRevokeOtherSessions(request: Request): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    await runtime.auth.api
      .revokeOtherSessions({ returnHeaders: true, headers: request.headers })
      .then(withAuthCookies);
    return noStoreJson({ ok: true });
  });
}

export function handleAdminGetSecurityOverview(request: Request): Promise<Response> {
  return withAdmin(request, async ({ admin, runtime }) => {
    const [user, passkeys] = await Promise.all([
      runtime.repositories.admins.findById(admin.id),
      runtime.auth.api
        .listPasskeys({ returnHeaders: true, headers: request.headers })
        .then(withAuthCookies)
        .catch(() => []),
    ]);
    const twoFactorEnabled = Boolean(user?.twoFactorEnabled);
    let backupCodeCount = 0;
    if (twoFactorEnabled) {
      try {
        const result = await runtime.auth.api
          .viewBackupCodes({ returnHeaders: true, body: { userId: admin.id } })
          .then(withAuthCookies);
        backupCodeCount = result.backupCodes.length;
      } catch {
        backupCodeCount = 0;
      }
    }
    return noStoreJson({
      twoFactorEnabled,
      backupCodeCount,
      passkeys: passkeys.map((key) => ({
        id: key.id,
        name: key.name ?? null,
        deviceType: key.deviceType,
        backedUp: key.backedUp,
        createdAt: key.createdAt ? new Date(key.createdAt).toISOString() : null,
      })),
    } satisfies AdminSecurityOverview);
  });
}
