import { defineMiddleware } from "astro:middleware";
import { getClientIp } from "@/server/access";
import { prepareBoundedRequest } from "@/server/request";
import { duringRequest, getHost } from "@/server/runtime";
import { checkApiWriteCsrf, pageRedirect, secureResponse } from "@/server/security";

export const onRequest = defineMiddleware(
  async ({ request, url, originPathname, locals, redirect }, next) => {
    let https = false;
    const response = await duringRequest(async () => {
      const host = await getHost();
      const config = host.getConfig();
      https = config.server.baseUrl.startsWith("https://");
      const bounded = await prepareBoundedRequest(
        request,
        locals.rawRemoteAddress,
        config,
        locals.proxyHeaders,
        originPathname,
      );
      if (bounded instanceof Response) return bounded;
      locals.boundedRequest = bounded.request;
      locals.bodyLimitExceeded = bounded.isExceeded;
      locals.clientIp = getClientIp(bounded.request);
      locals.setupRequired = host.isSetupRequired();

      const blocked = await checkApiWriteCsrf(bounded.request, originPathname);
      if (blocked) return blocked;

      const location = await pageRedirect(
        bounded.request,
        url,
        originPathname,
        locals.setupRequired,
      );
      if (location) {
        const redirected = redirect(location, 302);
        redirected.headers.set("Cache-Control", "private, no-store");
        return redirected;
      }

      try {
        const result = await next();
        if (!bounded.isExceeded()) return result;
        void result.body?.cancel();
      } catch (error) {
        if (!bounded.isExceeded()) throw error;
      }
      return new Response(null, { status: 413 });
    });
    return secureResponse(response, originPathname, https);
  },
);
