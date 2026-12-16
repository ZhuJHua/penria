export interface TransportRequest {
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string } | null;
}

export const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

export const hsts = "max-age=31536000; includeSubDomains";

export function captureTransport(req: TransportRequest) {
  const proxyHeaders: Record<string, string> = {};
  for (const name of [
    "x-forwarded-host",
    "x-forwarded-proto",
    "x-forwarded-for",
    "x-real-ip",
    "cf-connecting-ip",
  ]) {
    const value = req.headers[name];
    if (typeof value === "string") proxyHeaders[name] = value;
  }
  return { rawRemoteAddress: req.socket?.remoteAddress, proxyHeaders };
}
