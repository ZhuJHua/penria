import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { port } from "virtual:astro-node:config";
import { createApp } from "astro/app/entrypoint";
import { createRequestFromNodeRequest, getAbortControllerCleanup } from "astro/app/node";
import { setGetEnv } from "astro/env/setup";

setGetEnv((key) => process.env[key]);
const app = createApp({ streaming: true });

// Astro's middleware writer ignores the return value of ServerResponse.write().
export async function handler(req, res, _next, locals) {
  const request = createRequestFromNodeRequest(req, {
    allowedDomains: app.getAllowedDomains(),
    port,
  });
  try {
    const { status, headers, body } = await app.render(request, { addCookieHeader: true, locals });
    if (res.destroyed) return await body?.cancel();
    const outgoing = Object.fromEntries(headers);
    if (headers.has("set-cookie")) outgoing["set-cookie"] = headers.getSetCookie();
    if (status >= 400 && !headers.has("cache-control"))
      outgoing["cache-control"] = "private, no-store";
    res.writeHead(status, outgoing);
    if (!body) return res.end();
    await pipeline(Readable.fromWeb(body), res);
  } finally {
    getAbortControllerCleanup(req)?.();
  }
}
