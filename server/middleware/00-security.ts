import { defineMiddleware, type H3Event, toResponse } from "nitro/h3";
import { getClientIp } from "../http/access";
import { prepareBoundedRequest } from "../http/request";
import { duringRequest, getHost } from "../http/runtime";
import { checkApiWriteCsrf, pageRedirect, secureResponse } from "../http/security";
import { captureTransport, hsts, securityHeaders } from "../http/transport";

const kNotFound = Symbol.for("h3.notFound");

function stageErrorSecurityHeaders(event: H3Event, https: boolean) {
  const errHeaders = event.res.errHeaders;
  for (const [key, value] of Object.entries(securityHeaders)) errHeaders.set(key, value);
  if (https) errHeaders.set("Strict-Transport-Security", hsts);
  errHeaders.set("Cache-Control", "private, no-store");
}

export const securityMiddleware = defineMiddleware(async (event, next) => {
  let https = false;
  let unhandled = false;
  const pathname = event.url.pathname;

  const response = await duringRequest(async () => {
    const host = await getHost();
    const config = host.getConfig();
    https = config.server.baseUrl.startsWith("https://");
    stageErrorSecurityHeaders(event, https);

    const nodeReq = event.runtime?.node?.req;
    const transport = nodeReq ? captureTransport(nodeReq) : undefined;
    const bounded = await prepareBoundedRequest(
      event.req,
      transport?.rawRemoteAddress,
      config,
      transport?.proxyHeaders,
      pathname,
    );
    if (bounded instanceof Response) return bounded;

    event.context.boundedRequest = bounded.request;
    event.context.bodyLimitExceeded = bounded.isExceeded;
    event.context.clientIp = getClientIp(bounded.request);
    event.context.setupRequired = host.isSetupRequired();

    const blocked = await checkApiWriteCsrf(bounded.request, pathname);
    if (blocked) return blocked;

    const location = await pageRedirect(
      bounded.request,
      event.url,
      pathname,
      event.context.setupRequired,
    );
    if (location) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: location,
          "Cache-Control": "private, no-store",
        },
      });
    }

    try {
      const raw = await next();
      if (bounded.isExceeded()) {
        if (raw instanceof Response) void raw.body?.cancel();
        return new Response(null, { status: 413 });
      }
      if (raw === undefined || raw === kNotFound) {
        unhandled = true;
        return new Response(null, { status: 404 });
      }
      if (raw instanceof Response) return raw;
      return await toResponse(raw, event);
    } catch (error) {
      if (bounded.isExceeded()) return new Response(null, { status: 413 });
      throw error;
    }
  });

  if (unhandled) return undefined;
  return secureResponse(response, pathname, https);
});

export default securityMiddleware;
