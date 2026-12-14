const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function detectRequestOrigin(
  request: Request,
  server: { trustProxy: boolean; baseUrl: string },
): string {
  if (server.trustProxy) {
    const fwdHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    const fwdProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    if (fwdHost && (fwdProto === "http" || fwdProto === "https")) {
      try {
        return new URL(`${fwdProto}://${fwdHost}`).origin;
      } catch {}
    }
  }
  try {
    const url = new URL(request.url);
    if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
  } catch {}
  return new URL(server.baseUrl).origin;
}

function forbiddenOrigin() {
  return Response.json(
    { error: "forbidden_origin", message: "Forbidden origin" },
    { status: 403, headers: { "Cache-Control": "private, no-store" } },
  );
}

export function checkSetupWriteRequest(
  request: Request,
  host: {
    isSetupRequired(): boolean;
    getConfig(): { server: { trustProxy: boolean; baseUrl: string } };
    getSetupState(): { lockedByEnv: { baseUrl: boolean } };
  },
): Response | null {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return null;
  if (!host.isSetupRequired()) {
    return Response.json(
      { error: "setup_closed", message: "Setup is already completed" },
      { status: 409, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  const config = host.getConfig();
  if (request.headers.get("sec-fetch-site") === "cross-site") return forbiddenOrigin();
  const origin = request.headers.get("origin");
  if (!origin) return forbiddenOrigin();
  const configuredOrigin = new URL(config.server.baseUrl).origin;
  const { lockedByEnv } = host.getSetupState();
  const allowedOrigins = new Set<string>([configuredOrigin]);
  if (!lockedByEnv.baseUrl) {
    allowedOrigins.add(detectRequestOrigin(request, config.server));
  }
  if (!allowedOrigins.has(origin)) return forbiddenOrigin();
  return null;
}
