import { EventEmitter } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H3, H3Event, toNodeHandler } from "nitro/h3";
import { describe, expect, it, vi } from "vitest";
import { LocalStorageProvider } from "../core/providers/storage/local";
import { securityMiddleware } from "../middleware/00-security";
import { applyCspNonceToHtml, buildDocumentCsp, injectScriptNonce } from "../plugins/csp";
import { preventErrorCaching } from "../plugins/error-cache";
import * as runtime from "./runtime";
import { isPublicDocument, secureResponse } from "./security";

class PausedServerResponse extends EventEmitter {
  statusCode = 200;
  statusMessage = "";
  headersSent = false;
  destroyed = false;
  writableEnded = false;
  paused = true;
  readonly chunks: Buffer[] = [];
  readonly headers = new Map<string, string | string[]>();
  req = { method: "GET" };

  writeHead(status: number, ...args: unknown[]) {
    this.statusCode = status;
    this.headersSent = true;
    const rawHeaders = args.at(-1);
    if (Array.isArray(rawHeaders)) {
      for (let i = 0; i < rawHeaders.length; i += 2) {
        this.headers.set(String(rawHeaders[i]).toLowerCase(), String(rawHeaders[i + 1]));
      }
    }
    return this;
  }

  setHeader(name: string, value: string | string[]) {
    this.headers.set(name.toLowerCase(), value);
  }

  write(chunk: Uint8Array | string) {
    this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    return !this.paused;
  }

  drain() {
    this.paused = false;
    this.emit("drain");
  }

  end(chunk?: Uint8Array | string, cb?: () => void) {
    if (chunk) this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    this.writableEnded = true;
    cb?.();
    this.emit("finish");
    this.emit("close");
    return this;
  }

  abortClient() {
    this.destroyed = true;
    this.emit("close");
  }

  destroy() {
    this.destroyed = true;
    this.emit("close");
    return this;
  }
}

function makeNodeReq(url = "/api/media/large.bin"): IncomingMessage {
  return {
    method: "GET",
    url,
    headers: { host: "localhost:3000" },
    rawHeaders: ["host", "localhost:3000"],
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as IncomingMessage;
}

describe("Nitro v3 / srvx media streaming backpressure & abort cleanup", () => {
  it("applies backpressure against a paused socket and resumes cleanly on drain", async () => {
    const dir = await mkdtemp(join(tmpdir(), "penria-stream-"));
    try {
      const storage = new LocalStorageProvider(dir);
      // 512 KiB ensures multiple 64 KiB read chunks from file.createReadStream
      const payload = Buffer.alloc(512 * 1024, 0x61);
      await storage.put("media/large.bin", payload);

      const app = new H3();
      app.get("/api/media/large.bin", async () => {
        const opened = await storage.openRead("media/large.bin", (size) => ({
          start: 0,
          end: size - 1,
        }));
        expect(opened?.body).toBeTruthy();
        return new Response(opened!.body, {
          status: 200,
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Length": String(payload.length),
            "Content-Security-Policy": "sandbox; default-src 'none'",
          },
        });
      });

      const nodeHandler = toNodeHandler(app);
      const nodeRes = new PausedServerResponse();
      const streaming = nodeHandler(makeNodeReq(), nodeRes as unknown as ServerResponse);

      // Wait deterministically for the first chunk while socket is paused (write() returns false).
      await vi.waitFor(
        () => {
          expect(nodeRes.chunks.length).toBe(1);
        },
        { timeout: 3_000, interval: 10 },
      );
      // Confirm backpressure holds across subsequent turns without advancing further.
      await new Promise((resolve) => setImmediate(resolve));
      expect(nodeRes.chunks.length).toBe(1);
      expect(nodeRes.writableEnded).toBe(false);

      // Release backpressure and verify full payload arrives intact.
      nodeRes.drain();
      await streaming;
      expect(nodeRes.writableEnded).toBe(true);
      expect(nodeRes.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'");
      expect(Buffer.concat(nodeRes.chunks).length).toBe(payload.length);
      expect(Buffer.concat(nodeRes.chunks).equals(payload)).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("cancels the underlying stream and stops reading when client aborts mid-transfer", async () => {
    let pulls = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulls++;
          controller.enqueue(new Uint8Array(64 * 1024));
        },
        cancel() {
          cancelled = true;
        },
      },
      { highWaterMark: 1 },
    );

    const app = new H3();
    app.get(
      "/api/media/large.bin",
      () =>
        new Response(stream, {
          status: 200,
          headers: { "Content-Type": "application/octet-stream" },
        }),
    );

    const nodeHandler = toNodeHandler(app);
    const nodeRes = new PausedServerResponse();
    const streaming = nodeHandler(makeNodeReq(), nodeRes as unknown as ServerResponse);

    await vi.waitFor(
      () => {
        expect(nodeRes.chunks.length).toBe(1);
      },
      { timeout: 3_000, interval: 10 },
    );
    const pullsBeforeAbort = pulls;

    nodeRes.abortClient();
    await streaming;
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThanOrEqual(pullsBeforeAbort + 1);
  });
});

describe("Nitro v3 render:html CSP nonce plugin", () => {
  it("injects per-request cryptographic nonces into head/bodyPrepend/bodyAppend only and never html.body", () => {
    const html = {
      head: ['<meta charset="utf-8">', "<script>window.__THEME__=1</script>"],
      bodyPrepend: ['<script src="/pre.js"></script>'],
      body: ['<div id="__nuxt"><p>User prose</p><script>alert(1)</script></div>'],
      bodyAppend: [
        '<script type="application/json" id="__NUXT_DATA__">[]</script>',
        '<script type="module" src="/_nuxt/entry.js"></script>',
        '<script nonce="existing">ok()</script>',
      ],
    };
    const event = new H3Event(new Request("https://blog.example.org/"));
    const nonce = applyCspNonceToHtml(html, event, { allowHitokoto: true, allowTurnstile: true });

    expect(nonce.length).toBeGreaterThanOrEqual(20);
    expect(event.context.cspNonce).toBe(nonce);
    expect(html.head[1]).toBe(`<script nonce="${nonce}">window.__THEME__=1</script>`);
    expect(html.bodyPrepend[0]).toBe(`<script nonce="${nonce}" src="/pre.js"></script>`);
    // Never inject nonces into user-rendered html.body
    expect(html.body[0]).toContain("<script>alert(1)</script>");
    expect(html.body[0]).not.toContain(`nonce="${nonce}"`);
    expect(html.bodyAppend[0]).toContain(`nonce="${nonce}"`);
    expect(html.bodyAppend[1]).toContain(`nonce="${nonce}"`);
    // Existing nonce attribute is not duplicated
    expect(html.bodyAppend[2]).toBe('<script nonce="existing">ok()</script>');

    const csp = event.res.headers.get("content-security-policy");
    expect(csp).toContain(`script-src 'self' 'nonce-${nonce}' https://challenges.cloudflare.com`);
    expect(csp).toContain("connect-src 'self' https://v1.hitokoto.cn");
    expect(csp).toContain("frame-src https://challenges.cloudflare.com");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");

    // secureResponse should not duplicate frame-ancestors when already present
    const docResponse = new Response("<!doctype html>", {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": csp!,
      },
    });
    secureResponse(docResponse, "/", true);
    expect(docResponse.headers.get("content-security-policy")).toBe(csp);
  });

  it("includes SPA entry documents in the public caption policy", () => {
    for (const path of ["/", "/posts/example", "/categories", "/custom"]) {
      expect(isPublicDocument(path)).toBe(true);
    }
    for (const path of ["/ADMIN/login", "/Setup", "/API/public/site"]) {
      expect(isPublicDocument(path)).toBe(false);
    }
  });

  it("generates distinct nonces per request and keeps default CSP tight", () => {
    const a = injectScriptNonce("<script>1</script>", "n1");
    expect(a).toBe('<script nonce="n1">1</script>');

    const tight = buildDocumentCsp({ nonce: "abc" });
    expect(tight).toContain("script-src 'self' 'nonce-abc'");
    expect(tight).toContain("connect-src 'self'");
    expect(tight).not.toContain("hitokoto");
    expect(tight).not.toContain("cloudflare");
    expect(tight).toContain("frame-ancestors 'none'");
  });
});

describe("Nitro error cache policy", () => {
  it("stages security headers even when host boot fails", async () => {
    const boot = vi.spyOn(runtime, "getHost").mockRejectedValueOnce(new Error("boot failed"));
    try {
      const app = new H3({ silent: true, onResponse: preventErrorCaching });
      app.use(securityMiddleware);
      const response = await app.fetch(new Request("https://blog.example.org/setup"));
      expect(boot).toHaveBeenCalledOnce();
      expect(response.status).toBe(500);
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    } finally {
      boot.mockRestore();
    }
  });

  it("keeps Nuxt's internal HTML error document out of caches before status propagation", () => {
    const page = new Response("error", { headers: { "content-type": "text/html" } });
    secureResponse(page, "/__nuxt_error", false);
    expect(page.headers.get("cache-control")).toBe("private, no-store");
  });

  it("covers malformed URLs rejected before middleware and respects explicit policies", async () => {
    const app = new H3({ onResponse: preventErrorCaching });
    const handler = vi.fn(
      () => new Response(null, { status: 404, headers: { "Cache-Control": "public" } }),
    );
    app.use(handler);
    const response = await app.fetch(new Request("https://blog.example.org/%ZZ"));
    expect(handler).not.toHaveBeenCalled();
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const missing = await app.fetch(new Request("https://blog.example.org/missing"));
    expect(missing.headers.get("cache-control")).toBe("public");
  });
});
