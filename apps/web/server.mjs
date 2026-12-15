import { createReadStream, existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { handler } from "./dist/server/entry.mjs";
import { captureTransport, hsts, securityHeaders } from "./transport.ts";

if (!process.env.PENRIA_MIGRATIONS_ROOT && !process.env.PENRIA_MIGRATIONS_DIR) {
  for (const rel of ["./migrations", "../../packages/core/drizzle"]) {
    const candidate = fileURLToPath(new URL(rel, import.meta.url));
    if (existsSync(candidate)) {
      process.env.PENRIA_MIGRATIONS_ROOT = candidate;
      break;
    }
  }
}

const types = {
  ".avif": "image/avif",
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".mjs": "text/javascript; charset=utf-8",
  ".otf": "font/otf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".xml": "application/xml",
};

export async function indexAssets(directory, prefix = "", assets = new Map()) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!prefix && /^(?:api|admin|setup)(?:\.html)?$/i.test(entry.name)) continue;
    const file = join(directory, entry.name);
    const path = `${prefix}/${encodeURIComponent(entry.name)}`;
    if (entry.isDirectory()) await indexAssets(file, path, assets);
    if (entry.isFile())
      assets.set(path, {
        file,
        size: (await stat(file)).size,
        type: types[extname(file).toLowerCase()] ?? "application/octet-stream",
      });
  }
  return assets;
}

const assets = await indexAssets(fileURLToPath(new URL("./dist/client/", import.meta.url)));

async function serveStatic(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const path = req.url.split("?")[0];
  const entry = assets.get(path);
  if (!entry) return false;
  const { file, type } = entry;
  res.setHeader("Content-Type", type);
  res.setHeader("Content-Length", entry.size);
  res.setHeader(
    "Cache-Control",
    path.startsWith("/_astro/")
      ? "public, max-age=31536000, immutable"
      : "public, max-age=0, must-revalidate",
  );
  if (type.startsWith("text/html"))
    res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
  if (req.method === "HEAD") res.end();
  else await pipeline(createReadStream(file), res);
  return true;
}

const inFlight = new Set();
export const server = createServer(async (req, res) => {
  const completed = new Promise((resolve) => {
    res.once("finish", resolve);
    res.once("close", resolve);
  });
  inFlight.add(completed);
  completed.then(() => inFlight.delete(completed));

  const locals = captureTransport(req);
  for (const [name, value] of Object.entries(securityHeaders)) res.setHeader(name, value);
  try {
    const host = await globalThis.penria?.host;
    if ((host?.getConfig().server.baseUrl ?? process.env.PENRIA_BASE_URL)?.startsWith("https://")) {
      res.setHeader("Strict-Transport-Security", hsts);
    }
    if (!(await serveStatic(req, res))) await handler(req, res, undefined, locals);
  } catch (error) {
    if (res.destroyed) return;
    console.error(error);
    if (res.headersSent) res.destroy();
    else res.writeHead(500, { "Cache-Control": "private, no-store" }).end();
  }
});

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  await new Promise((resolve) => server.close(resolve));
  await Promise.all(inFlight);
  await globalThis.penria?.shutdown();
}

if (import.meta.main) {
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.on(signal, () => {
      shutdown().catch((error) => {
        console.error("Penria shutdown failed", error);
        process.exitCode = 1;
      });
    });
  }

  server.on("error", (error) => {
    console.error("Penria HTTP server failed", error);
    process.exitCode = 1;
  });
  server.listen(Number(process.env.PORT ?? 3000), process.env.HOST ?? "0.0.0.0");
}
