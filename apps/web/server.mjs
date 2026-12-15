import { createReadStream, existsSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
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

const client = await realpath(new URL("./dist/client/", import.meta.url));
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

async function serveStatic(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  let path;
  try {
    path = decodeURIComponent(req.url.split("?")[0]);
  } catch {
    return false;
  }
  if (
    !path.startsWith("/") ||
    path.includes("//") ||
    path.endsWith("/") ||
    /^\/(?:api|admin|setup)(?:\/|\.html$|$)/i.test(path)
  )
    return false;
  if (path.includes("\\") || path.includes("\0") || path.split("/").includes("..")) return false;
  let file = resolve(client, `.${path}`);
  if (!file.startsWith(client + sep)) return false;
  let info;
  try {
    file = await realpath(file);
    if (!file.startsWith(client + sep)) return false;
    info = await stat(file);
  } catch (error) {
    if (
      error.code === "ENOENT" ||
      error.code === "ENOTDIR" ||
      error.code === "ENAMETOOLONG" ||
      error.code === "ELOOP"
    )
      return false;
    throw error;
  }
  if (!info.isFile()) return false;

  const type = types[extname(file).toLowerCase()] ?? "application/octet-stream";
  res.setHeader("Content-Type", type);
  res.setHeader("Content-Length", info.size);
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
const server = createServer(async (req, res) => {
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
    else res.writeHead(500).end();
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
