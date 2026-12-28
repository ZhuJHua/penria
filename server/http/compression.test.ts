import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { compressResponse } from "./compression";

const body = JSON.stringify({ text: "正文".repeat(2000) });

interface RunInit {
  path?: string;
  method?: string;
  headers?: Record<string, string>;
}

function run(accept: string, init: RunInit = {}) {
  const request = new Request("http://penria.test/", {
    method: init.method ?? "GET",
    headers: { "accept-encoding": accept },
  });
  const response = new Response(body, {
    headers: { "Content-Type": "application/json", "Content-Length": "9", ...init.headers },
  });
  return compressResponse(request, response, init.path ?? "/api/public/home");
}

describe("compressResponse", () => {
  it("negotiates brotli, then gzip, and round-trips the body", async () => {
    const br = run("gzip, br");
    expect(br.headers.get("content-encoding")).toBe("br");
    expect(br.headers.get("vary")).toBe("Accept-Encoding");
    expect(br.headers.has("content-length")).toBe(false);
    expect(brotliDecompressSync(await br.arrayBuffer()).toString()).toBe(body);

    const gzip = run("br;q=0, gzip");
    expect(gzip.headers.get("content-encoding")).toBe("gzip");
    expect(gunzipSync(await gzip.arrayBuffer()).toString()).toBe(body);
  });

  it("varies but leaves the body alone for clients without a supported encoding", async () => {
    const response = run("identity");
    expect(response.headers.has("content-encoding")).toBe(false);
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(await response.text()).toBe(body);
  });

  it("skips token-bearing APIs, encoded bodies, other types, and non-GET requests", () => {
    const skipped: RunInit[] = [
      { path: "/api/posts/1/comments/mine" },
      { path: "/api/admin/posts" },
      { path: "/__nuxt_error" },
      { headers: { "Content-Type": "image/png" } },
      { headers: { "Content-Type": "application/json", "Content-Encoding": "gzip" } },
      { method: "POST" },
    ];
    for (const init of skipped) {
      expect(run("br", init).headers.get("content-encoding")).not.toBe("br");
    }
  });
});
