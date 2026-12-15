// Run with node --test tests/reader-smoke.mjs after the production build.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { mkdir, open, symlink, writeFile } from "node:fs/promises";
import { IncomingMessage } from "node:http";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const directory = mkdtempSync(join(tmpdir(), "penria-reader-"));
const email = "reader@example.com";
const password = "test-password-only";
for (const key of Object.keys(process.env)) {
  if (key.startsWith("PENRIA_")) Reflect.deleteProperty(process.env, key);
}
Object.assign(process.env, {
  PENRIA_DATA_DIR: directory,
  PENRIA_ADMIN_EMAIL: email,
  PENRIA_ADMIN_PASSWORD: password,
  PENRIA_MIGRATIONS_ROOT: fileURLToPath(
    new URL("../../../packages/core/drizzle/", import.meta.url),
  ),
});
const { handler } = await import("../dist/server/entry.mjs");
async function read(url, { cookie, body, method = body ? "POST" : "GET", status = 200 } = {}) {
  const req = new IncomingMessage(new Socket());
  req.url = url;
  req.method = method;
  req.headers = {
    host: "localhost:3000",
    "user-agent": "Mozilla/5.0",
    "sec-fetch-site": "same-origin",
    "content-type": "application/json",
    cookie,
  };
  if (body) req.push(Buffer.from(JSON.stringify(body)));
  req.push(null);
  const res = new PassThrough();
  res.req = req;
  res.writeHead = (code, headers) => {
    res.statusCode = code;
    res.headers = new Headers(headers);
  };
  const chunks = [];
  res.on("data", (data) => chunks.push(data));
  await handler(req, res, undefined, { rawRemoteAddress: "127.0.0.1" });
  const html = Buffer.concat(chunks).toString();
  assert.equal(res.statusCode, status, url);
  return {
    html,
    headers: res.headers,
    csp: res.headers.get("content-security-policy"),
    cache: res.headers.get("cache-control"),
  };
}
function doc(text, lang) {
  return {
    type: "doc",
    attrs: { v: 3 },
    content: [
      {
        type: lang ? "codeBlock" : "paragraph",
        ...(lang ? { attrs: { language: lang } } : {}),
        content: [{ type: "text", text }],
      },
    ],
  };
}
let admin, locked, guestbook, ordinary;
before(async () => {
  await read("/");
  const runtime = (await globalThis.penria.host).requireRuntime();
  const login = await runtime.auth.api.signInEmail({
    body: { email, password },
    returnHeaders: true,
  });
  admin = login.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
  const { id } = login.response.user;
  await runtime.moments.create(id, { contentMd: "Only admin", visibility: "private" });
  assert.doesNotMatch((await read("/")).html, /href="\/moments"/);
  const dashboard = await read("/", { cookie: admin });
  assert.equal(dashboard.cache, "private, no-store");
  assert.match(dashboard.html, /href="\/moments"/);
  const { html } = await read("/api/admin/moments", {
    cookie: admin,
    status: 201,
    body: {
      contentMd: "Hello ![image](https://example.org/test.png)",
      tags: ["test"],
      pinned: true,
    },
  });
  assert.equal(JSON.parse(html).moment.visibility, "public");
  guestbook = JSON.parse(
    (
      await read("/api/admin/pages", {
        cookie: admin,
        status: 201,
        body: {
          slug: "message",
          title: "Messages",
          contentJson: doc("Hi!"),
          allowComments: true,
          status: "published",
          showInNav: true,
        },
      })
    ).html,
  ).page;
  await runtime.pages.create(id, { slug: "draft", title: "Draft", contentJson: doc("Draft!") });
  for (const [slug, extra] of Object.entries({
    ordinary: { tags: ["shared"] },
    math: { contentJson: doc("$x^2$") },
    diagram: { contentJson: doc("graph TD\nA-->B", "mermaid") },
    secret: { visibility: "private" },
    direct: { visibility: "unlisted", tags: ["shared", "hidden"] },
    locked: { accessPassword: "pass", excerpt: "SECRET EXCERPT" },
  })) {
    const item = await runtime.posts.create(id, {
      title: slug,
      slug,
      contentJson: doc(`secret-${slug}`),
      status: "published",
      ...extra,
    });
    if (slug === "ordinary") ordinary = item.id;
    if (slug === "locked") locked = item.id;
  }
});
after(async () => {
  await globalThis.penria?.shutdown();
  rmSync(directory, { recursive: true, force: true });
});
test("SSR navigation and filtered moments never hydrate or reveal private notes", async () => {
  for (const path of ["/", "/moments?tag=test"]) {
    const { html, cache } = await read(path);
    assert.equal(cache, "private, no-cache");
    assert.match(html, /href="\/moments"/);
    assert.match(html, /href="\/message"/);
    assert.doesNotMatch(
      html,
      /<astro-island|Only admin|SECRET EXCERPT|secret-locked|href="\/posts\/(secret|direct)"/,
    );
    const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)];
    assert.equal(scripts.length, 1);
    assert.match(scripts[0][1], /PublicLayout/);
    if (path === "/") assert.match(html, /lock-mark/);
    else assert.match(html, /loading="lazy"/);
  }
  assert.doesNotMatch((await read("/moments?tag=missing")).html, /test.png/);
  const beyond = await read("/moments?tag=test&page=10000", { status: 302 });
  assert.equal(beyond.headers.get("location"), "/moments?tag=test");
  const privateView = await read("/moments", { cookie: admin });
  assert.match(privateView.html, /Only admin/);
  assert.equal(privateView.cache, "private, no-store");
});
test("malformed URL encoding returns a non-cacheable Astro error", async () => {
  assert.equal((await read("/%ZZ", { status: 400 })).cache, "private, no-store");
});

test("draft, unlisted, private and locked articles have separate access and cache behavior", async () => {
  for (const path of ["/posts/secret", "/draft"])
    assert.equal((await read(path, { status: 404 })).cache, "private, no-store");
  assert.equal((await read("/admin", { status: 302 })).cache, "private, no-store");
  assert.match((await read("/draft?preview=draft", { cookie: admin })).html, /Draft!/);
  const direct = await read("/posts/direct");
  assert.match(direct.html, /noindex, nofollow/);
  assert.equal(direct.cache, "private, no-store");
  assert.match(direct.html, /href="\/tags\/shared"/);
  assert.match(direct.html, /<span class="meta-tag">\s*#hidden\s*<\/span>/);
  assert.doesNotMatch(direct.html, /href="\/tags\/hidden"/);
  await read("/tags/shared");
  await read("/tags/hidden", { status: 404 });
  const bypass = await read("/posts/secret", { cookie: admin });
  assert.equal(bypass.cache, "private, no-store");
  assert.match(bypass.html, /secret-secret/);
  const gate = await read("/posts/locked");
  assert.match(gate.html, /data-unlock/);
  assert.match(gate.html, /data-busy="[^"]+\{seconds\}/);
  assert.doesNotMatch(
    gate.html,
    /secret-locked|SECRET EXCERPT|data-post-id|<astro-island|data-article|class="toc-/,
  );
  assert.equal(gate.cache, "private, no-store");
  const url = `/api/posts/${locked}`;
  await read(`${url}/comments`, { status: 403 });
  const res = await read(`${url}/unlock`, { body: { password: "pass" } });
  const cookie = res.headers.get("set-cookie").split(";")[0];
  const open = await read("/posts/locked", { cookie });
  assert.match(open.html, /secret-locked/);
  assert.equal(open.cache, "private, no-store");
  assert.equal((await read(`${url}/comments`, { cookie })).cache, "private, no-store");
  for (const path of ["/rss.xml", "/atom.xml", "/sitemap.xml"])
    assert.doesNotMatch((await read(path)).html, /posts\/(locked|direct|secret)/);
});
test("page comments bootstrap without engagement and stale saves conflict", async () => {
  const { html } = await read("/message");
  assert.match(html, /targetKind/);
  assert.doesNotMatch(html, /data-post-id|reader-actions/);
  const mine = JSON.parse((await read(`/api/pages/${guestbook.id}/comments/mine`)).html);
  assert.ok(mine.formToken);
  assert.equal(mine.liked, undefined);
  const target = `/api/pages/${guestbook.id}/comments`;
  const comment = JSON.parse(
    (
      await read(target, {
        status: 201,
        cookie: admin,
        body: { authorName: "Owner", contentMd: "Welcome!" },
      })
    ).html,
  ).comment;
  assert.equal(comment.pageId, guestbook.id);
  assert.equal(comment.postId, null);
  assert.match((await read("/message")).html, /Welcome!/);
  assert.match((await read(target)).html, /Welcome!/);
  await read(`/api/admin/pages/${guestbook.id}`, {
    cookie: admin,
    method: "PATCH",
    body: { title: "stale", expectedVersion: guestbook.version + 1 },
    status: 409,
  });
});
test("only math links KaTeX, only diagrams and editors permit inline style elements", async () => {
  for (const path of [
    "/posts/ordinary",
    "/posts/math",
    "/posts/diagram",
    "/admin/login",
    "/admin/pages/new",
    "/admin/posts/new",
    "/moments",
  ]) {
    const { html, csp } = await read(path, { cookie: path.endsWith("/new") ? admin : undefined });
    assert.equal(/<link [^>]*href="[^"]*katex.min/.test(html), path === "/posts/math", path);
    assert.equal(
      /style-src-elem [^;]*'unsafe-inline'/.test(csp),
      path === "/posts/diagram" || path.endsWith("/new"),
      path,
    );
    assert.match(csp, /script-src [^;]*'strict-dynamic'/);
    assert.doesNotMatch(csp, /script-src [^;]*'unsafe-inline'/);
    for (const [, attrs, code] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
      const src = attrs.match(/src="([^"]+)"/)?.[1];
      const data = src ? readFileSync(new URL(`../dist/client${src}`, import.meta.url)) : code;
      const hash = createHash("sha256").update(data).digest("base64");
      assert.ok(csp.includes(hash), `${path} ${src ?? attrs} hash`);
    }
  }
});

test("admin mutations update navigation, visibility and rendered assets", async () => {
  await read("/api/admin/pages", { status: 401 });
  await read("/api/admin/moments", { status: 401 });
  const create = async (kind, body) =>
    JSON.parse((await read(`/api/admin/${kind}`, { body, cookie: admin, status: 201 })).html);
  const { page } = await create("pages", {
    title: "Notebook",
    slug: "notebook",
    showInNav: true,
    navOrder: -1,
    contentJson: doc("$a+b$"),
  });
  const path = `/api/admin/pages/${page.id}`;
  await read(path, {
    method: "PATCH",
    cookie: admin,
    body: { expectedVersion: page.version, status: "published" },
  });
  const html = (await read("/notebook")).html;
  assert.match(html, /katex.min/);
  assert.doesNotMatch(html, /<astro-island/);
  assert.ok(html.indexOf('href="/notebook"') < html.indexOf('href="/message"'));
  await read(path, { method: "DELETE", cookie: admin });
  await read("/notebook", { status: 404 });
  const { moment } = await create("moments", { contentMd: "Today", tags: ["now"] });
  const item = `/api/admin/moments/${moment.id}`;
  assert.match((await read("/moments?tag=now")).html, /Today/);
  await read(item, {
    method: "PATCH",
    cookie: admin,
    body: { visibility: "private", expectedUpdatedAt: moment.updatedAt },
  });
  const conflict = await read(item, {
    method: "PATCH",
    cookie: admin,
    status: 409,
    body: { contentMd: "Stale", expectedUpdatedAt: moment.updatedAt },
  });
  assert.equal(JSON.parse(conflict.html).error, "moment_conflict");
  assert.doesNotMatch((await read("/moments?tag=now")).html, /Today/);
  await read(item, { method: "DELETE", cookie: admin });
  assert.doesNotMatch((await read("/api/admin/moments", { cookie: admin })).html, /Today/);
  const { html: preview } = await read("/api/admin/posts/preview", {
    cookie: admin,
    body: { contentJson: doc("$a^2$") },
  });
  assert.equal(JSON.parse(preview).hasMath, true);
});

test("static index excludes links, reserved routes and later additions", async () => {
  const { indexAssets } = await import("../server.mjs");
  const root = join(directory, "client");
  await mkdir(join(root, "admin"), { recursive: true });
  await writeFile(join(root, "admin", "index.html"), "private");
  await writeFile(join(root, "ok file.txt"), "ok");
  await symlink(directory, join(root, "linked-dir"));
  await symlink(join(root, "ok file.txt"), join(root, "linked-file"));
  const assets = await indexAssets(root);
  await writeFile(join(root, "late.txt"), "late");
  assert.deepEqual([...assets.keys()], ["/ok%20file.txt"]);
});

test("paused media socket bounds file reads and abort closes the descriptor", {
  timeout: 5000,
}, async (t) => {
  const { server } = await import("../server.mjs");
  const runtime = (await globalThis.penria.host).requireRuntime();
  const size = 64 * 1024 * 1024;
  const file = await open(join(directory, "uploads", "large"), "w");
  await file.truncate(size);
  const proto = Object.getPrototypeOf(file);
  await file.close();
  const stream = t.mock.method(proto, "createReadStream");
  t.mock.method(runtime.repositories.media, "findById", async () => ({
    status: "ready",
    visibility: "public",
    mimeType: "video/mp4",
    storageKey: "large",
    sha256: "test",
  }));
  // A real socket pair exercises the production HTTP parser/writer without binding a port.
  const child = spawn(
    process.execPath,
    [
      "-e",
      String.raw`
   const client=new (require("node:net").Socket)({fd:3,readable:true,writable:true});
   client.once("data",chunk=>{
     client.pause();
     process.on("message",()=>client.destroy());
     process.send(chunk.toString("ascii",0,12));
   });
   client.write("GET /api/media/large HTTP/1.1\r\nHost: localhost:3000\r\n\r\n");
 `,
    ],
    { stdio: ["ignore", "ignore", "inherit", "pipe", "ipc"] },
  );
  t.after(() => child.kill());
  const received = once(child, "message");
  server.emit("connection", child.stdio[3]);
  child.stdio[3].resume();
  assert.equal((await received)[0], "HTTP/1.1 200");
  await delay(250);
  const source = stream.mock.calls[0].result;
  assert.equal(source.closed, false);
  assert.ok(source.bytesRead > 0 && source.bytesRead < size / 2, String(source.bytesRead));
  const closed = new Promise((resolve) => source.once("close", resolve));
  child.send("abort");
  await closed;
  assert.equal(source.closed, true);
});

test("view cookies separate readers behind one proxy", async () => {
  const url = `/api/posts/${ordinary}/view`;
  const first = await read(url, { method: "POST" });
  const cookie = first.headers.get("set-cookie").split(";")[0];
  assert.equal(JSON.parse(first.html).counted, true);
  assert.equal(JSON.parse((await read(url, { method: "POST", cookie })).html).counted, false);
  assert.equal(JSON.parse((await read(url, { method: "POST" })).html).counted, true);
});
