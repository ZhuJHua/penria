import { CLIENT_IP_HEADER } from "@penria/core";
import {
  type ApiKeyScope,
  changePasswordSchema,
  createApiKeySchema,
  updateSiteSettingsSchema,
} from "@penria/schema";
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
    }),
  );
}

export function handleAdminUpdateSettings(request: Request): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const body = await parseJsonBody(request, updateSiteSettingsSchema);
    if (!body.ok) return body.response;
    return noStoreJson({
      settings: await runtime.settings.update(body.data),
      locked: runtime.config.site.locked,
    });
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
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
      })),
    });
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
    });
  });
}

function scopesToPermissions(scopes: ApiKeyScope[]): Record<string, string[]> {
  const perms: Record<string, string[]> = {};
  for (const scope of scopes) {
    const [resource, action] = scope.split(":") as [string, string];
    const list = perms[resource] ?? [];
    if (!list.includes(action)) list.push(action);
    perms[resource] = list;
  }
  return perms;
}

export function handleAdminListApiKeys(request: Request): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const result = await runtime.auth.api
      .listApiKeys({ returnHeaders: true, headers: request.headers })
      .then(withAuthCookies);
    const keys = Array.isArray(result) ? result : result.apiKeys;
    return noStoreJson({
      apiKeys: keys.map((k) => ({
        id: k.id,
        name: k.name ?? "",
        prefix: k.prefix ?? "penria_",
        start: k.start ?? "",
        enabled: k.enabled ?? true,
        permissions: k.permissions ?? null,
        expiresAt: k.expiresAt ? new Date(k.expiresAt).toISOString() : null,
        lastRequest: k.lastRequest ? new Date(k.lastRequest).toISOString() : null,
        createdAt: new Date(k.createdAt).toISOString(),
      })),
    });
  });
}

export function handleAdminCreateApiKey(request: Request): Promise<Response> {
  return withAdmin(request, async ({ admin, runtime }) => {
    const body = await parseJsonBody(request, createApiKeySchema);
    if (!body.ok) return body.response;
    const created = await runtime.auth.api
      .createApiKey({
        returnHeaders: true,
        body: {
          userId: admin.id,
          name: body.data.name,
          expiresIn: body.data.expiresInDays ? body.data.expiresInDays * 86_400 : undefined,
          permissions: scopesToPermissions(body.data.scopes),
        },
      })
      .then(withAuthCookies);
    return noStoreJson(
      {
        apiKey: {
          id: created.id,
          name: created.name ?? body.data.name,
          key: created.key,
          prefix: created.prefix ?? "penria_",
          start: created.start ?? "",
          permissions: created.permissions ?? null,
          expiresAt: created.expiresAt ? new Date(created.expiresAt).toISOString() : null,
          createdAt: new Date(created.createdAt).toISOString(),
        },
      },
      201,
    );
  });
}

export function handleAdminDeleteApiKey(request: Request, id: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    try {
      await runtime.auth.api
        .deleteApiKey({ returnHeaders: true, headers: request.headers, body: { keyId: id } })
        .then(withAuthCookies);
      return noStoreJson({ deleted: true });
    } catch {
      return jsonError("not_found", 404, "API key not found");
    }
  });
}
