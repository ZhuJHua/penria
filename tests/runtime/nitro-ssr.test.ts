import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const SERVER_ENTRY = join(ROOT, ".output/server/index.mjs");
const MIGRATIONS_ROOT = join(ROOT, "drizzle");
const HAS_BUILT_SERVER = existsSync(SERVER_ENTRY);

const ADMIN_EMAIL = "admin@penria.test";
const ADMIN_PASSWORD = "PenriaRuntimeTestPassword!123";

function getFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("Failed to resolve ephemeral port")));
        return;
      }
      const { port } = addr;
      server.close((err) => (err ? reject(err) : resolvePort(port)));
    });
  });
}

function buildIsolatedEnv(overrides: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("PENRIA_") && key !== "NITRO_PORT" && key !== "NITRO_HOST") {
      env[key] = value;
    }
  }
  return { ...env, ...overrides };
}

async function waitForHealth(
  baseUrl: string,
  child: ChildProcess,
  getLogs: () => string,
  timeoutMs = 20_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `Nitro server exited prematurely with code ${child.exitCode}.\nLogs:\n${getLogs()}`,
      );
    }
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // Server still booting.
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
  }
  throw new Error(`Timed out waiting for Nitro server at ${baseUrl}.\nLogs:\n${getLogs()}`);
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.killed) return;
  const exited = new Promise<void>((resolveExit) => {
    child.once("exit", () => resolveExit());
  });
  child.kill("SIGTERM");
  const timer = setTimeout(() => {
    if (child.exitCode === null) child.kill("SIGKILL");
  }, 5_000);
  timer.unref();
  await exited;
  clearTimeout(timer);
}

function extractCookieHeader(headers: Headers): string {
  const cookies = headers.getSetCookie();
  return cookies
    .map((raw) => raw.split(";")[0]?.trim())
    .filter((pair): pair is string => Boolean(pair))
    .join("; ");
}

function paragraphDoc(text: string) {
  return {
    type: "doc",
    attrs: { v: 3 },
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text }],
      },
    ],
  };
}

describe.skipIf(!HAS_BUILT_SERVER)(
  HAS_BUILT_SERVER
    ? "real built Nitro SSR runtime (.output/server/index.mjs)"
    : "real built Nitro SSR runtime (skipped: run `pnpm build` to generate .output/server/index.mjs)",
  () => {
    let dataDir = "";
    let baseUrl = "";
    let child: ChildProcess | undefined;
    let logs = "";

    beforeAll(async () => {
      dataDir = await mkdtemp(join(tmpdir(), "penria-nitro-ssr-"));
      const port = await getFreePort();
      baseUrl = `http://127.0.0.1:${port}`;

      child = spawn(process.execPath, [SERVER_ENTRY], {
        cwd: ROOT,
        env: buildIsolatedEnv({
          HOST: "127.0.0.1",
          PORT: String(port),
          NITRO_HOST: "127.0.0.1",
          NITRO_PORT: String(port),
          PENRIA_DATA_DIR: dataDir,
          PENRIA_MIGRATIONS_ROOT: MIGRATIONS_ROOT,
          PENRIA_BASE_URL: baseUrl,
          PENRIA_ADMIN_EMAIL: ADMIN_EMAIL,
          PENRIA_ADMIN_PASSWORD: ADMIN_PASSWORD,
        }),
        stdio: ["ignore", "pipe", "pipe"],
      });

      child.stdout?.on("data", (chunk: Buffer) => {
        logs += chunk.toString("utf8");
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        logs += chunk.toString("utf8");
      });

      await waitForHealth(baseUrl, child, () => logs);
    }, 30_000);

    afterAll(async () => {
      if (child) {
        await stopChild(child);
      }
      if (dataDir) {
        await rm(dataDir, { recursive: true, force: true });
      }
    });

    it("serves /api/health with 200 { ok: true }", async () => {
      const res = await fetch(`${baseUrl}/api/health`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { ok: boolean; mode: string; setupRequired: boolean };
      expect(body.ok).toBe(true);
      expect(body.mode).toBe("active");
      expect(body.setupRequired).toBe(false);
    });

    it("compresses public documents and shared JSON but not token-bearing APIs", async () => {
      const headersOf = async (path: string) =>
        (await fetch(`${baseUrl}${path}`, { headers: { "Accept-Encoding": "br" } })).headers;
      for (const path of ["/", "/api/public/home"]) {
        const headers = await headersOf(path);
        expect(headers.get("content-encoding")).toBe("br");
        expect(headers.get("vary")).toMatch(/accept-encoding/i);
      }
      expect((await headersOf("/api/public/home")).get("cdn-cache-control")).toContain("public");
      expect((await headersOf("/api/public/site")).has("cdn-cache-control")).toBe(false);
      expect((await headersOf("/api/health")).has("content-encoding")).toBe(false);
    });

    it("renders / with 200 HTML, CSP nonce, and required security headers", async () => {
      const res = await fetch(`${baseUrl}/`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/html");

      const csp = res.headers.get("content-security-policy") ?? "";
      const nonceMatch = csp.match(/'nonce-([A-Za-z0-9+/=_-]{16,})'/);
      expect(nonceMatch).not.toBeNull();
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");

      const html = await res.text();
      expect(html).toContain(`nonce="${nonceMatch![1]}"`);
    });

    it("redirects unauthenticated GET /admin to /admin/login without rendering sessionExpired notice", async () => {
      const res = await fetch(`${baseUrl}/admin`, { redirect: "manual" });
      expect(res.status).toBe(302);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      const location = res.headers.get("location") ?? "";
      expect(location.startsWith("/admin/login")).toBe(true);

      const loginRes = await fetch(`${baseUrl}${location}`);
      expect(loginRes.status).toBe(200);
      expect(loginRes.headers.get("cache-control")).toBe("private, no-store");
      const loginHtml = await loginRes.text();
      expect(loginHtml).not.toContain("登录已过期");
      expect(loginHtml).not.toContain("Session expired");
    });

    it("supports admin sign-in, post creation, and visibility enforcement on /posts/:slug", async () => {
      const signInRes = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: baseUrl,
        },
        body: JSON.stringify({
          email: ADMIN_EMAIL,
          password: ADMIN_PASSWORD,
        }),
      });
      expect(signInRes.status).toBe(200);

      const cookie = extractCookieHeader(signInRes.headers);
      expect(cookie).toContain("better-auth.session_token=");

      const createPost = async (payload: Record<string, unknown>) => {
        const res = await fetch(`${baseUrl}/api/admin/posts`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: baseUrl,
            Cookie: cookie,
          },
          body: JSON.stringify(payload),
        });
        expect(res.status).toBe(201);
        return (await res.json()) as { post: { id: string; slug: string } };
      };

      const publicBody = "Public runtime SSR content marker 42.";
      const lockedSecret = "Top-secret password-protected prose that must never leak.";
      const privateSecret = "Private post prose that must return 404.";

      const publicCreated = await createPost({
        title: "Runtime Public Post",
        slug: "runtime-public-post",
        status: "published",
        visibility: "public",
        contentJson: paragraphDoc(publicBody),
      });
      const lockedCreated = await createPost({
        title: "Runtime Locked Post",
        slug: "runtime-locked-post",
        status: "published",
        visibility: "public",
        accessPassword: "secret-passphrase",
        contentJson: paragraphDoc(lockedSecret),
      });
      const privateCreated = await createPost({
        title: "Runtime Private Post",
        slug: "runtime-private-post",
        status: "published",
        visibility: "private",
        contentJson: paragraphDoc(privateSecret),
      });

      // Unauthenticated GET for public post -> 200 rendered HTML with body
      const publicRes = await fetch(`${baseUrl}/posts/${publicCreated.post.slug}`);
      expect(publicRes.status).toBe(200);
      const publicHtml = await publicRes.text();
      expect(publicHtml).toContain("Runtime Public Post");
      expect(publicHtml).toContain(publicBody);

      // Unauthenticated GET for password-protected post -> 200 locked prompt without leaking body
      const lockedRes = await fetch(`${baseUrl}/posts/${lockedCreated.post.slug}`);
      expect(lockedRes.status).toBe(200);
      const lockedHtml = await lockedRes.text();
      expect(lockedHtml).toContain("Runtime Locked Post");
      expect(lockedHtml).toContain('type="password"');
      expect(lockedHtml).not.toContain(lockedSecret);

      // Unauthenticated GET for private post -> 404 without leaking body
      const privateRes = await fetch(`${baseUrl}/posts/${privateCreated.post.slug}`);
      expect(privateRes.status).toBe(404);
      const privateHtml = await privateRes.text();
      expect(privateHtml).not.toContain(privateSecret);
    });

    it("returns 404 for unknown routes and respects locale/theme cookies on error.vue", async () => {
      const res = await fetch(`${baseUrl}/does-not-exist-404`, {
        headers: {
          Accept: "text/html",
          Cookie: "penria_locale=en; penria_theme=dark",
        },
      });
      expect(res.status).toBe(404);
      expect(res.headers.get("content-type")).toContain("text/html");
      const html = await res.text();
      expect(html).toContain('lang="en"');
      expect(html).toContain('data-theme="dark"');
    });
  },
);
