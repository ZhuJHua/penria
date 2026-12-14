import { CLIENT_IP_HEADER, extractTrustedClientIp } from "@penria/core";
import type { PenriaConfig } from "@penria/schema";

const MIB = 1024 * 1024;

export function resolveTrustedClientIp(
  headers: Headers,
  remoteAddress: string | undefined,
  server: PenriaConfig["server"],
) {
  headers.delete(CLIENT_IP_HEADER);
  const proxyIp = server.trustProxy && extractTrustedClientIp(headers, server.clientIpHeader);
  return proxyIp || remoteAddress || "";
}

export function resolveMaxBodyBytes(method: string, pathname: string, config: PenriaConfig) {
  if (method === "POST") {
    if (/^\/api\/posts\/[^/]+\/unlock\/?$/.test(pathname)) return 1024;
    if (/^\/api\/admin\/media\/?$/.test(pathname))
      return (config.storage.maxUploadSizeMb + 1) * MIB;
    if (/^\/api\/admin\/fonts\/[^/]+\/?$/.test(pathname)) return 33 * MIB;
  }
  return MIB;
}

export async function prepareBoundedRequest(
  request: Request,
  remoteAddress: string | undefined,
  config: PenriaConfig,
  proxyHeaders?: Record<string, string>,
  originPathname?: string,
) {
  const headers = new Headers(request.headers);
  if (config.server.trustProxy && proxyHeaders) {
    for (const [name, value] of Object.entries(proxyHeaders)) headers.set(name, value);
  }
  const clientIp = resolveTrustedClientIp(headers, remoteAddress, config.server);
  if (clientIp) headers.set(CLIENT_IP_HEADER, clientIp);

  const url = new URL(request.url);
  const pathname = originPathname ?? url.pathname;
  // Astro falls back to localhost for unconfigured hosts. Setup needs the actual direct origin.
  const host = headers.get("host");
  if (
    (pathname.startsWith("/api/setup/") || pathname === "/setup" || pathname === "/setup/") &&
    host &&
    /^[\w.\-[\]:]+$/.test(host)
  ) {
    url.port = "";
    url.host = host;
  }

  const { method, signal } = request;
  const maxBytes = resolveMaxBodyBytes(method, pathname, config);
  if (method !== "GET" && method !== "HEAD" && Number(headers.get("content-length")) > maxBytes) {
    return new Response(null, { status: 413 });
  }

  let exceeded = false;
  let received = 0;
  const init: RequestInit & { duplex?: "half" } = { method, headers, signal };
  if (request.body) {
    init.duplex = "half";
    const limited = request.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          received += chunk.byteLength;
          if (received > maxBytes) {
            exceeded = true;
            controller.error(new Error("Request body too large"));
            return;
          }
          controller.enqueue(chunk);
        },
      }),
      // Cancelling the Node request would close the socket before we can send 413.
      { preventCancel: true },
    );
    // Standard writes may mutate without ever reading their body.
    if (maxBytes <= MIB) {
      try {
        init.body = await new Response(limited).arrayBuffer();
      } catch (error) {
        if (exceeded) return new Response(null, { status: 413 });
        throw error;
      }
    } else {
      init.body = limited;
    }
  }
  return { request: new Request(url, init), isExceeded: () => exceeded };
}
