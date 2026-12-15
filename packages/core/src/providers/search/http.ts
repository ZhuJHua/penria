import { request as http } from "node:http";
import { request as https } from "node:https";
import { Readable } from "node:stream";
import { createSafeLookup, type DnsLookupFn, safeSetupHost } from "../../setup/ssrf";

export function requestMeili(
  url: URL,
  options: {
    method?: string;
    headers: Record<string, string>;
    body?: string;
    signal: AbortSignal;
    lookup?: DnsLookupFn;
  },
): Promise<Response> {
  safeSetupHost(url.hostname);
  const request = url.protocol === "https:" ? https : http;
  const { body, lookup, ...init } = options;
  return new Promise((resolve, reject) => {
    const req = request(url, { ...init, lookup: createSafeLookup(lookup) }, (res) => {
      const status = res.statusCode!;
      if (status < 200 || status >= 600 || (status >= 300 && status < 400)) {
        res.destroy();
        reject(new Error("Unexpected Meilisearch HTTP status"));
        return;
      }
      if (status === 204 || status === 205) {
        res.resume();
        resolve(new Response(null, { status }));
        return;
      }
      resolve(new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>, { status }));
    });
    req.on("error", reject);
    req.end(body);
  });
}
