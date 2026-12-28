import type { IncomingMessage } from "node:http";
import { H3Event } from "nitro/h3";
import { describe, expect, it, vi } from "vitest";
import { adminApi } from "../../app/utils/admin-api";
import { unlockMessage } from "../../shared/lib/unlock-message";
import { createPostSchema, penriaConfigSchema, updatePostDraftSchema } from "../../shared/schema";
import deleteFont from "../api/admin/fonts/[slot].delete";
import updateFontWeights from "../api/admin/fonts/[slot].patch";
import withdrawPost from "../api/admin/posts/[id]/withdraw.post";
import unlock from "../api/posts/[id]/unlock.post";
import {
  CLIENT_IP_HEADER,
  CommentError,
  FontError,
  MediaUploadError,
  MomentConflictError,
  PostError,
  parseSchemaOnce,
  resolveAccess,
} from "../core";
import { securityMiddleware } from "../middleware/00-security";
import { parseJsonBody } from "./access";
import {
  handleGetMyPendingComments,
  handleGetPublicComments,
  handleSubmitComment,
} from "./comments";
import { endpoint } from "./endpoint";
import { readMedia } from "./media";
import { getPageData } from "./page";
import { handleAdminWithdrawPost, handleLike, handleRecordView } from "./posts";
import { handlePublicPage, handlePublicPost } from "./public";
import { prepareBoundedRequest, resolveMaxBodyBytes, resolveTrustedClientIp } from "./request";
import { duringRequest, withAuthCookies } from "./runtime";
import {
  checkAdminWriteCsrf,
  checkSameOriginWriteCsrf,
  checkSetupWriteCsrf,
  pageRedirect,
  secureResponse,
} from "./security";
import { handleCompleteSetup, handleTestSetupConnection } from "./setup";
import { detectRequestOrigin } from "./setup-guard";

const baseUrl = "https://blog.example.org";
const config = penriaConfigSchema.parse({ server: { baseUrl }, storage: { maxUploadSizeMb: 4 } });
const MIB = 1024 * 1024;
const remote = "192.0.2.10";
const withdraw = vi.fn();
const limiter = vi.fn();
const unlockPassword = vi.fn();
const findById = vi.fn();
const canReadMedia = vi.fn();
const storageGet = vi.fn();
const storageOpenStream = vi.fn((buf: Buffer) => new Response(new Uint8Array(buf)).body);
const openRead = vi.fn(
  async (_key: string, select: (size: number) => { start: number; end: number } | null) => {
    const buf: Buffer | undefined = await storageGet();
    if (!buf) return null;
    const range = select(buf.length);
    return {
      size: buf.length,
      body: range ? storageOpenStream(buf.subarray(range.start, range.end + 1)) : null,
    };
  },
);
const listPublic = vi.fn<() => Promise<unknown[]>>(async () => []);
const resolveBySlug = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => null);
const published = {
  id: "id",
  status: "published",
  publishedAt: new Date(0),
  visibility: "public",
  passwordHash: "hash",
  allowComments: true,
};
const remove = vi.fn();
const updateWeights = vi.fn();
const getSession = vi.fn<
  ({ headers }: { headers: Headers }) => Promise<{
    headers: Headers;
    response: { user: { id?: string; role: string } } | null;
  }>
>(async ({ headers }) => ({
  headers: new Headers(),
  response: headers.get("cookie")?.includes("session=valid") ? { user: { role: "admin" } } : null,
}));
const setupRequired = vi.fn(() => true);
const getPublicSettings = vi.fn(async () => undefined);
const listNavPages = vi.fn(async () => [{ slug: "about", title: "About" }]);
const hasPublicMoments = vi.fn(async () => true);
const taxonomy = { getPublic: async () => ({ categories: [], categoryTree: [], tags: [] }) };
const listAdminMoments = vi.fn(async () => []);

vi.mock("./runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./runtime")>()),
  getServerConfig: async () => config,
  getRuntime: async () => ({
    config,
    taxonomy,
    posts: {
      resolveBySlug,
      withdraw,
      reconcileScheduledIfDue: async () => false,
      getPublishedStats: async () => ({ totalPosts: 0, latestPublishedAt: null }),
    },
    moments: {
      getLatestPublicAt: async () => null,
    },
    rateLimit: limiter,
    postAccess: {
      resolveAccess,
      unlock: async (_id: string, _password: string, charge: () => Promise<void>) => {
        await charge();
        return unlockPassword();
      },
      canReadMedia,
    },
    storage: { get: storageGet, openRead },
    comments: {
      listPublic,
      getPublicApprovedStats: async () => ({ totalComments: 0, latestCommentAt: null }),
    },
    repositories: {
      posts: { findById },
      pages: {
        getBySlug: async () => null,
        getById: async (id: string) => ({
          status: id === "draft" ? "draft" : "published",
          allowComments: true,
        }),
      },
      media: {
        findById: async (id: string) => ({
          status: "ready",
          visibility: id === "public-media" || id === "html-media" ? "public" : "private",
          mimeType: id === "html-media" ? "text/html" : "image/png",
          originalName: id === "html-media" ? "note.html" : "photo.png",
          sha256: "sha",
          storageKey: "img",
        }),
      },
    },
    fonts: { updateWeights, remove },
    auth: {
      api: {
        getSession,
      },
    },
  }),
  getHost: async () => ({
    isSetupRequired: setupRequired,
    getConfig: () => config,
    getSetupState: () => ({ lockedByEnv: { baseUrl: false } }),
    getRuntime: () => ({
      taxonomy,
      settings: { getPublic: getPublicSettings },
      pages: { listNavPages },
      moments: { hasPublicMoments, listAdmin: listAdminMoments },
    }),
  }),
}));

function makeEvent(
  request: Request,
  options?: { remoteAddress?: string; params?: Record<string, string> },
) {
  const req = request as Request & {
    runtime?: { name: "node"; node?: { req: IncomingMessage } };
  };
  if (options?.remoteAddress) {
    req.runtime = {
      name: "node",
      node: {
        req: {
          headers: {},
          socket: { remoteAddress: options.remoteAddress },
        } as unknown as IncomingMessage,
      },
    };
  }
  return new H3Event(req, options?.params ? { params: options.params } : undefined);
}

function write(headers: HeadersInit, method = "POST") {
  return new Request("http://localhost:3000/api/setup/verify-token", { method, headers });
}

describe("transport trust", () => {
  it("uses only the socket without proxy trust, even on GET", async () => {
    const headers = new Headers({ [CLIENT_IP_HEADER]: "spoof", "x-forwarded-for": "spoof" });
    const request = new Request(baseUrl, { headers });
    for (const address of [remote, undefined]) {
      const bounded = await prepareBoundedRequest(request, address, config);
      if (bounded instanceof Response) throw new Error("unexpected rejection");
      expect(bounded.request.headers.get(CLIENT_IP_HEADER)).toBe(address ?? null);
    }
    expect(resolveTrustedClientIp(headers, remote, config.server)).toBe(remote);
    expect(headers.has(CLIENT_IP_HEADER)).toBe(false);
  });

  it("uses the configured proxy header and falls back to the socket", () => {
    const server = { ...config.server, trustProxy: true };
    const headers = new Headers({
      "x-forwarded-for": "spoof, 198.51.100.3, ",
      "cf-connecting-ip": "203.0.113.1",
      [CLIENT_IP_HEADER]: "spoof",
    });
    expect(resolveTrustedClientIp(headers, remote, server)).toBe("198.51.100.3");
    expect(
      resolveTrustedClientIp(headers, remote, { ...server, clientIpHeader: "cf-connecting-ip" }),
    ).toBe("203.0.113.1");
    expect(resolveTrustedClientIp(new Headers(), remote, server)).toBe(remote);
    expect(
      resolveTrustedClientIp(
        new Headers({ "x-forwarded-for": "not-an-ip, ::ffff:203.0.113.9" }),
        remote,
        server,
      ),
    ).toBe("203.0.113.9");
    expect(
      resolveTrustedClientIp(new Headers({ "x-forwarded-for": "not-an-ip" }), remote, server),
    ).toBe(remote);
  });

  it("uses the direct host for the initial setup page", async () => {
    const request = new Request("http://localhost/setup", { headers: { host: "blog.local:8080" } });
    const result = await prepareBoundedRequest(request, remote, config);
    if (result instanceof Response) throw new Error("unexpected rejection");
    expect(result.request.url).toBe("http://blog.local:8080/setup");
  });

  it("restores direct setup hosts and trusted proxy metadata", async () => {
    const request = write({ host: "blog.local" });
    const proxy = {
      "x-forwarded-host": "proxy.example.org",
      "x-forwarded-proto": "https",
      "x-forwarded-for": "198.51.100.4",
    };
    for (const trustProxy of [true, false]) {
      const server = { ...config.server, trustProxy };
      const result = await prepareBoundedRequest(request, remote, { ...config, server }, proxy);
      if (result instanceof Response) throw new Error("unexpected rejection");
      expect(detectRequestOrigin(result.request, server)).toBe(
        trustProxy ? "https://proxy.example.org" : "http://blog.local",
      );
      expect(result.request.headers.get(CLIENT_IP_HEADER)).toBe(
        trustProxy ? "198.51.100.4" : remote,
      );
    }
  });
});

describe("route-aware body limits", () => {
  it.each([
    ["/api/posts/a/comments", 1],
    ["/api/admin/media", 5],
    ["/api/admin/fonts/reading", 33],
  ] as const)("enforces declared and streamed limits on %s", async (path, mib) => {
    const limit = mib * MIB;
    const url = baseUrl + path;
    expect(resolveMaxBodyBytes("POST", path, config)).toBe(limit);
    expect(resolveMaxBodyBytes("POST", `${path}/`, config)).toBe(limit);
    expect(resolveMaxBodyBytes("PATCH", path, config)).toBe(MIB);
    for (const length of [limit, limit + 1]) {
      const declared = new Request(url, {
        method: "POST",
        headers: { "content-length": String(length) },
      });
      const result = await prepareBoundedRequest(declared, remote, config);
      expect(result instanceof Response ? result.status : null).toBe(length > limit ? 413 : null);
    }

    const chunk = new Uint8Array(MIB);
    const body = new ReadableStream({
      start(controller) {
        for (let i = 0; i < mib; i++) controller.enqueue(chunk);
        controller.enqueue(new Uint8Array(1));
        controller.close();
      },
    });
    const init = { body, method: "POST", duplex: "half" };
    const result = await prepareBoundedRequest(new Request(url, init), remote, config);
    if (mib === 1) {
      expect(result).toMatchObject({ status: 413 });
      return;
    }
    if (result instanceof Response) throw new Error("unexpected rejection");
    const reader = result.request.body!.getReader();
    for (let i = 0; i < mib; i++) expect((await reader.read()).value).toBe(chunk);
    expect(result.isExceeded()).toBe(false);
    await expect(reader.read()).rejects.toThrow("Request body too large");
    expect(result.isExceeded()).toBe(true);
  });

  it.each([
    ["POST", "/api/setup/complete", true],
    ["POST", "/api/posts/a/view", false],
  ] as const)(
    "rejects oversized chunks before dispatching %s %s",
    async (method, path, consumes) => {
      const url = new URL(path, baseUrl);
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(MIB));
          controller.enqueue(new Uint8Array(1));
          controller.close();
        },
      });
      const init = { method, body, duplex: "half" };
      const event = makeEvent(new Request(url, init));
      const mutate = vi.fn();
      const next = vi.fn(async () => {
        if (consumes) await event.context.boundedRequest!.text();
        mutate();
        return new Response();
      });
      const response = (await securityMiddleware(event, next)) as Response;
      expect(response?.status).toBe(413);
      expect(response?.headers.get("x-frame-options")).toBe("DENY");
      expect(next).not.toHaveBeenCalled();
      expect(mutate).not.toHaveBeenCalled();
    },
  );

  it("replays a verified standard body at the limit", async () => {
    const body = "x".repeat(MIB);
    const bounded = await prepareBoundedRequest(
      new Request(baseUrl, { method: "PATCH", body }),
      remote,
      config,
    );
    if (bounded instanceof Response) throw new Error("unexpected rejection");
    expect(await bounded.request.text()).toBe(body);
  });

  it("returns 413 when an upload exceeds the limit even if the handler catches parse errors", async () => {
    for (const caught of [true, false]) {
      const url = new URL("/api/admin/media", baseUrl);
      const request = new Request(url, {
        method: "POST",
        headers: { origin: baseUrl },
        body: new Uint8Array(5 * MIB + 1),
      });
      const event = makeEvent(request, { remoteAddress: remote });
      const response = (await securityMiddleware(event, async () => {
        const parsed = event.context.boundedRequest!.arrayBuffer();
        if (caught) await parsed.catch(() => null);
        else await parsed;
        return new Response(null, { status: 400 });
      })) as Response;
      expect(event.context.boundedRequest?.headers.get(CLIENT_IP_HEADER)).toBe(remote);
      expect(response?.status).toBe(413);
    }
  });
});

describe("admin write conflicts", () => {
  function adminRequest(path: string, init: RequestInit) {
    const headers = new Headers(init.headers);
    headers.set("cookie", "session=valid");
    return new Request(new URL(path, baseUrl), { ...init, headers });
  }

  it("allows an empty withdrawal and rejects malformed or invalid versions before mutation", async () => {
    withdraw.mockReset().mockResolvedValue({ id: "a", status: "draft" });
    for (const [body, status] of [
      [undefined, 200],
      ["", 200],
      ["{", 400],
      ['{"expectedDraftVersion":-1}', 422],
      ['{"expectedVersion":0}', 422],
    ] as const) {
      const request = adminRequest("/api/admin/posts/a/withdraw", { method: "POST", body });
      expect((await handleAdminWithdrawPost(request, "a")).status).toBe(status);
    }
    expect(withdraw.mock.calls).toEqual([
      ["a", {}],
      ["a", {}],
    ]);
  });

  it("passes both versions to withdrawal and surfaces a stale editor conflict", async () => {
    using fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url, init) =>
        withdrawPost(makeEvent(adminRequest(String(url), init!), { params: { id: "a" } })),
      );
    withdraw.mockRejectedValueOnce(
      new PostError("conflict", 409, "Draft changed", { currentVersion: 3 }),
    );
    const versions = { expectedVersion: 2, expectedDraftVersion: 0 };
    await expect(adminApi.withdrawPost("a", versions)).rejects.toMatchObject({
      status: 409,
      code: "conflict",
      message: "Draft changed",
      details: { currentVersion: 3 },
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(withdraw).toHaveBeenLastCalledWith("a", versions);
  });

  it("forwards the confirmed bundle on delete and reports replacement", async () => {
    using fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url, init) =>
        deleteFont(makeEvent(adminRequest(String(url), init!), { params: { slot: "ui" } })),
      );
    remove.mockRejectedValueOnce(new FontError("font_bundle_conflict", 409, "Font changed", null));
    await expect(adminApi.deleteFont("ui", "old+bundle")).rejects.toMatchObject({
      status: 409,
      code: "font_bundle_conflict",
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledWith("ui", "old+bundle");
  });

  it("returns current slot metadata to the client when a font was removed", async () => {
    using fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url, init) =>
        updateFontWeights(makeEvent(adminRequest(String(url), init!), { params: { slot: "ui" } })),
      );
    updateWeights.mockRejectedValueOnce(
      new FontError("font_bundle_conflict", 409, "Font changed", null),
    );
    const reset = { expectedBundleId: "previous", resetToDefaults: true } as const;
    await expect(adminApi.updateFontWeights("ui", reset)).rejects.toMatchObject({
      status: 409,
      code: "font_bundle_conflict",
      details: { currentFont: null },
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(updateWeights).toHaveBeenCalledWith("ui", reset);
  });
});

describe("domain errors at the API boundary", () => {
  const respond = (error: Error) =>
    endpoint(async () => {
      throw error;
    })(makeEvent(new Request(baseUrl)));

  it("keeps upload and moment conflict messages private", async () => {
    for (const error of [
      new MediaUploadError("invalid_image", 400, "Invalid bytes"),
      new MomentConflictError(),
    ]) {
      const response = await respond(error);
      expect(response.status).toBe(error.status);
      expect(await response.json()).toEqual({ error: error.code });
    }
  });

  it("returns comment retry seconds in the header", async () => {
    const response = await respond(new CommentError("rate_limited", 429, "Wait", 10));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("10");
    expect(await response.json()).toEqual({ error: "rate_limited", message: "Wait" });
  });

  it("propagates unknown errors", async () => {
    const error = new Error("unexpected");
    await expect(respond(error)).rejects.toBe(error);
  });
});

describe("CSRF", () => {
  it("evaluates fetch metadata, origin, and referer precedence", async () => {
    const cases: [Record<string, string>, boolean][] = [
      [{ "sec-fetch-site": "same-origin", origin: "null" }, true],
      [{ "sec-fetch-site": "cross-site", origin: baseUrl }, false],
      [{ "sec-fetch-site": "same-site", origin: baseUrl }, false],
      [{ origin: baseUrl }, true],
      [{ origin: "https://other.example.org", referer: baseUrl }, false],
      [{ referer: `${baseUrl}/admin` }, true],
      [{ referer: `${baseUrl}.invalid/` }, false],
      [{ referer: "malformed" }, false],
      [{}, false],
    ];
    for (const [headers, allowed] of cases) {
      for (const check of [checkSameOriginWriteCsrf, checkAdminWriteCsrf]) {
        expect((await check(write(headers)))?.status ?? null).toBe(allowed ? null : 403);
      }
    }
  });

  it("rejects Bearer-only requests without same-origin headers for admin CSRF", async () => {
    const authorization = "Bearer penria_test-123";
    expect((await checkAdminWriteCsrf(write({ authorization })))?.status).toBe(403);
    expect((await checkSameOriginWriteCsrf(write({ authorization })))?.status).toBe(403);
  });

  it("rejects malformed Meilisearch URLs before probing or completing setup", async () => {
    const search = { driver: "meilisearch", url: "http://user:pass@meili:7700" };
    const missingToken = await handleTestSetupConnection(
      new Request(baseUrl, { method: "POST", body: JSON.stringify({ service: "search" }) }),
    );
    expect(await missingToken.json()).toMatchObject({ error: "validation_error" });
    const request = (body: object) =>
      new Request(baseUrl, { method: "POST", body: JSON.stringify({ token: "token", ...body }) });
    for (const response of [
      await handleTestSetupConnection(request({ service: "search", config: search })),
      await handleCompleteSetup(
        request({
          infrastructure: {
            database: { driver: "sqlite" },
            search,
          },
        }),
      ),
    ]) {
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({ error: "invalid_config" });
    }
  });

  it("keeps safe methods open and prioritizes closed setup over origin checks", async () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      for (const check of [checkSetupWriteCsrf, checkAdminWriteCsrf, checkSameOriginWriteCsrf]) {
        expect(await check(write({}, method))).toBeNull();
      }
    }
    expect(await checkSetupWriteCsrf(write({ origin: baseUrl }))).toBeNull();
    expect(await checkSetupWriteCsrf(write({ origin: "http://localhost:3000" }))).toBeNull();
    expect((await checkSetupWriteCsrf(write({})))?.status).toBe(403);
    const crossSite = write({ "sec-fetch-site": "cross-site", origin: baseUrl });
    expect((await checkSetupWriteCsrf(crossSite))?.status).toBe(403);
    setupRequired.mockReturnValueOnce(false);
    const closed = await checkSetupWriteCsrf(crossSite);
    expect(closed?.status).toBe(409);
    expect(await closed?.json()).toMatchObject({ error: "setup_closed" });
  });
});

describe("responses", () => {
  it("skips navigation queries when ?nav=0 or admin/setup routes are requested", async () => {
    listNavPages.mockClear();
    hasPublicMoments.mockClear();
    listAdminMoments.mockClear();
    getSession.mockClear();

    for (const path of ["/api/public/site?nav=0", "/admin", "/admin/posts", "/setup"]) {
      const page = await getPageData(
        new Request(`${baseUrl}${path}`, { headers: { cookie: "session=valid" } }),
      );
      expect(page.navigation, path).toBeUndefined();
    }
    expect(listNavPages).not.toHaveBeenCalled();
    expect(hasPublicMoments).not.toHaveBeenCalled();
    expect(listAdminMoments).not.toHaveBeenCalled();
    expect(getSession).not.toHaveBeenCalled();

    const publicPage = await getPageData(new Request(`${baseUrl}/api/public/site`));
    expect(publicPage.navigation).toEqual({
      pages: [{ slug: "about", title: "About" }],
      admin: false,
      moments: true,
    });
    expect(listNavPages).toHaveBeenCalledOnce();
    expect(hasPublicMoments).toHaveBeenCalledOnce();
  });

  it("does not refresh sessions on internal article and page reads", async () => {
    const request = new Request(`${baseUrl}/example?preview=draft`, {
      headers: { cookie: "session=valid" },
    });
    getSession.mockClear();
    await handlePublicPost(new Request(baseUrl, { headers: request.headers }), "example");
    await handlePublicPage(request, "example");
    expect(getSession).toHaveBeenCalledTimes(2);
    for (const [options] of getSession.mock.calls) {
      expect(options).toMatchObject({ query: { disableRefresh: true } });
    }
    await pageRedirect(request, new URL("/admin", baseUrl), "/admin", false);
    expect(getSession.mock.calls.at(-1)?.[0]).not.toHaveProperty("query");
  });

  it("serializes PublicPostResponse without duplicating article.post", async () => {
    const samplePost = {
      id: "01J00000000000000000000001",
      slug: "single-payload",
      title: "Single Payload",
      excerpt: "Summary",
      cover: null,
      category: null,
      tags: [],
      pinned: false,
      wordCount: 42,
      readingTimeMinutes: 1,
      viewCount: 10,
      likeCount: 3,
      commentCount: 1,
      publishedAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      visibility: "public" as const,
      passwordProtected: false,
      contentHtml: "<p>Rendered once</p>",
      toc: [{ id: "h1", level: 2, text: "Section" }],
      allowComments: true,
      authorName: "Admin",
      neighbors: { prev: null, next: null },
    };
    const sampleComment = {
      id: "01J00000000000000000000002",
      targetKind: "post" as const,
      targetId: samplePost.id,
      postId: samplePost.id,
      pageId: null,
      rootId: null,
      replyToId: null,
      replyToAuthorName: null,
      isAuthor: false,
      authorName: "Reader",
      authorUrl: null,
      avatarHash: null,
      contentHtml: "<p>Hi</p>",
      status: "approved" as const,
      createdAt: "2026-01-03T00:00:00.000Z",
    };

    resolveBySlug.mockResolvedValueOnce({ kind: "readable", post: samplePost });
    listPublic.mockResolvedValueOnce([sampleComment]);
    const liveRes = await handlePublicPost(
      new Request(`${baseUrl}/api/public/posts/single-payload`),
      "single-payload",
    );
    expect(liveRes.status).toBe(200);
    const liveBody = (await liveRes.json()) as Record<string, unknown>;
    expect(liveBody.kind).toBe("readable");
    expect(liveBody.post).toEqual(samplePost);
    expect(liveBody.comments).toEqual([sampleComment]);
    expect("article" in liveBody).toBe(false);

    resolveBySlug.mockResolvedValueOnce({ kind: "readable", post: samplePost });
    const previewRes = await handlePublicPost(
      new Request(`${baseUrl}/api/public/posts/single-payload?preview=published`, {
        headers: { cookie: "session=valid" },
      }),
      "single-payload",
    );
    expect(previewRes.status).toBe(200);
    const previewBody = (await previewRes.json()) as Record<string, unknown>;
    expect(previewBody.kind).toBe("readable");
    expect(previewBody.preview).toBe("published");
    expect(previewBody.comments).toBeNull();
    expect(previewBody.allowTurnstile).toBe(false);
    expect("article" in previewBody).toBe(false);

    resolveBySlug.mockResolvedValueOnce({
      kind: "locked",
      id: samplePost.id,
      title: samplePost.title,
      visibility: "public",
    });
    const lockedRes = await handlePublicPost(
      new Request(`${baseUrl}/api/public/posts/single-payload`),
      "single-payload",
    );
    expect(lockedRes.status).toBe(200);
    expect(await lockedRes.json()).toEqual({
      kind: "locked",
      id: samplePost.id,
      title: samplePost.title,
      visibility: "public",
    });
  });

  it("skips redundant Zod re-parsing for objects already validated by parseJsonBody", async () => {
    const req = new Request(`${baseUrl}/api/admin/posts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Single Parse",
        contentJson: {
          type: "doc",
          attrs: { v: 3 },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }],
        },
      }),
    });
    const parsed = await parseJsonBody(req, createPostSchema);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const createParseSpy = vi.spyOn(createPostSchema, "parse");
    const updateParseSpy = vi.spyOn(updatePostDraftSchema, "parse");
    try {
      // Already parsed by parseJsonBody with createPostSchema: returns the same reference without re-parsing.
      expect(parseSchemaOnce(createPostSchema, parsed.data)).toBe(parsed.data);
      expect(createParseSpy).not.toHaveBeenCalled();

      // A different schema still validates even when given an object validated by another schema.
      expect(() => parseSchemaOnce(updatePostDraftSchema, parsed.data)).toThrow();
      expect(updateParseSpy).toHaveBeenCalledTimes(1);

      // Direct unparsed input still validates and applies schema defaults.
      const direct = parseSchemaOnce(createPostSchema, { title: "Direct" });
      expect(createParseSpy).toHaveBeenCalledTimes(1);
      expect(direct).toMatchObject({
        title: "Direct",
        visibility: "public",
        status: "draft",
        allowComments: true,
        pinned: false,
      });
    } finally {
      createParseSpy.mockRestore();
      updateParseSpy.mockRestore();
    }
  });

  it("redirects only page paths during setup", async () => {
    for (const path of [
      "/",
      "/posts/a",
      "/moments",
      "/message",
      "/categories",
      "/tags/a",
      "/archives",
      "/about",
      "/rss",
      "/admin/login",
      "/ADMIN/pages/new",
    ]) {
      expect(await pageRedirect(new Request(baseUrl), new URL(path, baseUrl), path, true)).toBe(
        "/setup",
      );
    }
    for (const path of [
      "/setup",
      "/Setup",
      "/api/health",
      "/rss.xml",
      "/atom.xml",
      "/sitemap.xml",
      "/robots.txt",
      "/_nuxt/test.js",
    ]) {
      expect(
        await pageRedirect(new Request(baseUrl), new URL(path, baseUrl), path, true),
      ).toBeNull();
    }
  });

  it("preserves the admin destination and rejects redirects outside the dashboard", async () => {
    const redirect = (href: string, signedIn = false) => {
      const url = new URL(href, baseUrl);
      const request = new Request(url, { headers: signedIn ? { cookie: "session=valid" } : {} });
      return pageRedirect(request, url, url.pathname, false);
    };
    expect(await redirect("/Setup")).toBe("/admin");
    expect(await redirect("/ADMIN/pages/new")).toBe("/admin/login?redirect=%2FADMIN%2Fpages%2Fnew");
    expect(await redirect("/AdMiN/LoGiN")).toBeNull();
    expect(await redirect("/ADMIN/LOGIN?redirect=/ADMIN/LOGIN", true)).toBe("/admin");
    expect(await redirect("/setup")).toBe("/admin");
    expect(await redirect("/admin/posts?draft=1")).toBe(
      "/admin/login?redirect=%2Fadmin%2Fposts%3Fdraft%3D1",
    );
    expect(await redirect("/admin/login/")).toBeNull();
    expect(await redirect("/admin/login?redirect=%2Fadmin%2Fposts", true)).toBe("/admin/posts");
    expect(await redirect("/admin/login?redirect=//example.org", true)).toBe("/admin");
    expect(await redirect("/admin/posts", true)).toBeNull();
  });

  it.each([
    ["/API/Admin/new", 403],
    ["/Api/Setup/new", 409],
    ["/api/new-route", 403],
    ["/api/auth/session", 200],
    ["/api/admin/new", 403],
    ["/api/setup/new", 409],
  ] as const)("guards writes to %s before dispatch", async (path, status) => {
    setupRequired.mockReturnValueOnce(false).mockReturnValueOnce(false);
    const url = new URL(path, baseUrl);
    const event = makeEvent(new Request(url, { method: "PATCH" }));
    const response = (await securityMiddleware(event, async () => new Response())) as Response;
    expect(response?.status).toBe(status);
    expect(response?.headers.get("cache-control")).toBe("private, no-store");
    setupRequired.mockReset();
  });
  it.each(["/ADMIN/pages/new", "/Setup", "/API/ADMIN/posts"])("protects mixed-case %s", (path) => {
    const res = new Response(null, { headers: { "Cache-Control": "public" } });
    expect(secureResponse(res, path, false).headers.get("cache-control")).toBe("private, no-store");
  });

  it("defaults API and error responses to private and honors explicit public policy", () => {
    for (const [path, status] of [
      ["/api/new", 200],
      ["/broken", 500],
    ] as const) {
      expect(
        secureResponse(new Response(null, { status }), path, false).headers.get("cache-control"),
      ).toBe("private, no-store");
      expect(
        secureResponse(
          new Response(null, { status, headers: { "Cache-Control": "public" } }),
          path,
          false,
        ).headers.get("cache-control"),
      ).toBe("public");
    }
  });
  it("secures private HTML, non-HTML admin redirects, public HTML, and preserves sandbox CSP", () => {
    const html = new Response("", { headers: { "content-type": "text/html" } });
    const { headers } = secureResponse(html, "/admin", true);
    expect(headers.get("cache-control")).toBe("private, no-store");
    expect(headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect(headers.has("strict-transport-security")).toBe(true);

    const adminRedirect = new Response(null, {
      status: 302,
      headers: { location: "/admin/login" },
    });
    expect(secureResponse(adminRedirect, "/admin", true).headers.get("cache-control")).toBe(
      "private, no-store",
    );

    const publicHtml = new Response("", {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
    expect(secureResponse(publicHtml, "/posts/hello", true).headers.get("cache-control")).toBe(
      "private, no-cache",
    );

    const lockedHtml = new Response("", {
      headers: { "content-type": "text/html", "cache-control": "private, no-store" },
    });
    expect(secureResponse(lockedHtml, "/posts/locked", true).headers.get("cache-control")).toBe(
      "private, no-store",
    );

    const media = new Response("", {
      headers: { "content-type": "text/html", "content-security-policy": "sandbox" },
    });
    secureResponse(media, "/api/media/a", false);
    expect(media.headers.get("content-security-policy")).toBe("sandbox, frame-ancestors 'none'");
    expect(media.headers.has("strict-transport-security")).toBe(false);

    const docHtml = new Response("", {
      headers: { "content-type": "text/html", "content-security-policy": "default-src 'self'" },
    });
    expect(
      secureResponse(docHtml, "/posts/hello", true).headers.get("content-security-policy"),
    ).toBe("default-src 'self', frame-ancestors 'none'");

    const authApi = new Response("{}", { headers: { "content-type": "application/json" } });
    expect(
      secureResponse(authApi, "/api/auth/list-sessions", true).headers.get("cache-control"),
    ).toBe("private, no-store");

    const withCookie = new Response("{}", {
      headers: { "cache-control": "public, max-age=60", "set-cookie": "s=1; HttpOnly" },
    });
    expect(
      secureResponse(withCookie, "/api/posts/1/comments", true).headers.get("cache-control"),
    ).toBe("private, no-store");
  });

  it("keeps internal auth cookies separate across concurrent requests", async () => {
    await Promise.all(
      ["a", "b"].map(async (id) => {
        const response = await duringRequest(async () => {
          await Promise.resolve();
          const headers = new Headers();
          headers.append("Set-Cookie", `session=${id}`);
          headers.append("Set-Cookie", `refresh=${id}`);
          withAuthCookies({ headers, response: null });
          return new Response(null, { headers: { "Set-Cookie": `visitor=${id}` } });
        });
        expect(response.headers.getSetCookie()).toEqual([
          `visitor=${id}`,
          `session=${id}`,
          `refresh=${id}`,
        ]);
      }),
    );
  });
});

describe("reader access", () => {
  const target = { kind: "post", id: "id" } as const;
  const path = "/api/posts/id/unlock";
  const unlockRequest = async (origin = baseUrl) => {
    const request = new Request(baseUrl + path, {
      method: "POST",
      headers: { origin, [CLIENT_IP_HEADER]: remote, "content-type": "application/json" },
      body: JSON.stringify({ password: "candidate" }),
    });
    const event = makeEvent(request, { remoteAddress: remote, params: { id: "id" } });
    return (await securityMiddleware(event, async () => await unlock(event))) as Response;
  };
  it("bounds unlock bodies, checks the origin and rate-limits attempts", async () => {
    expect(resolveMaxBodyBytes("POST", path, config)).toBe(1024);
    const result = await prepareBoundedRequest(
      new Request(baseUrl + path, { method: "POST", body: "x".repeat(1025) }),
      remote,
      config,
    );
    expect(result).toMatchObject({ status: 413 });
    findById.mockResolvedValue(published);
    expect((await unlockRequest("https://cross.example")).status).toBe(403);
    limiter.mockReturnValueOnce({ allowed: false, retryAfterSeconds: 13 });
    const limited = await unlockRequest();
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("13");
    expect(await limited.json()).toEqual({ error: "rate_limited" });
    expect(limiter).toHaveBeenCalledWith("unlock", "id:192.0.2.10", 5, 60000);
    expect(unlockPassword).not.toHaveBeenCalled();
  });
  it("shows overload retry time separately from password errors", async () => {
    findById.mockResolvedValue(published);
    limiter.mockReturnValue({ allowed: true });
    unlockPassword.mockRejectedValueOnce(new PostError("service_busy", 503, "Busy", undefined, 5));
    const res = await unlockRequest();
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("5");
    const messages = {
      busy: "Retry in {seconds}",
      error: "Invalid password",
      wait: "Rate limited",
    };
    expect(unlockMessage(res, messages)).toBe("Retry in 5");
    expect(unlockMessage(new Response(null, { status: 403 }), messages)).toBe("Invalid password");
  });
  it("sets an HTTPS-only per-post token only after successful verification", async () => {
    findById.mockResolvedValue(published);
    limiter.mockReturnValue({ allowed: true });
    unlockPassword
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ token: "signed", expiresAt: Date.now() + 86400000 });
    const denied = await unlockRequest();
    expect(denied.status).toBe(403);
    expect(denied.headers.has("set-cookie")).toBe(false);
    expect(await denied.json()).toEqual({ error: "invalid_password" });
    const res = await unlockRequest();
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("set-cookie")).toMatch(
      /^penria_unlock_id=signed; Path=\/; Max-Age=\d+; HttpOnly; SameSite=Lax; Secure$/,
    );
  });
  it("gates all engagement methods by visibility", async () => {
    const get = new Request(baseUrl);
    const post = write({});
    for (const [visibility, status] of [
      ["private", 404],
      ["public", 403],
      ["unlisted", 403],
    ] as const) {
      findById.mockResolvedValue({ ...published, visibility });
      const results = await Promise.all([
        handleGetPublicComments(get, target),
        handleGetMyPendingComments(get, target),
        handleSubmitComment(post, target),
        handleLike(get, "id"),
        handleLike(write({}, "PUT"), "id"),
        handleRecordView(post, "id"),
      ]);
      for (const response of results) {
        expect(response.status).toBe(status);
        expect(response.headers.get("cache-control")).toBe("private, no-store");
      }
    }
  });
  it("allows direct unlisted reads and private admin reads without shared caching", async () => {
    for (const visibility of ["private", "unlisted"]) {
      findById.mockResolvedValue({ ...published, visibility, passwordHash: null });
      const req = new Request(baseUrl, {
        headers: visibility === "private" ? { cookie: "session=valid" } : {},
      });
      const res = await handleGetPublicComments(req, target);
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
    }
  });
  it("routes public page comments by kind and hides drafts", async () => {
    const req = new Request(baseUrl);
    const page = { kind: "page", id: "message" } as const;
    expect((await handleGetPublicComments(req, page)).status).toBe(200);
    expect(listPublic).toHaveBeenCalledWith(page, expect.objectContaining({ isAdmin: false }), {
      verifiedReadable: true,
    });
    expect((await handleGetPublicComments(req, { ...page, id: "draft" })).status).toBe(404);
  });
  it("checks private media before conditional and range processing", async () => {
    const request = new Request(baseUrl, {
      headers: { "if-none-match": "*", range: "bytes=0-1", cookie: "penria_unlock_id=token" },
    });
    canReadMedia
      .mockResolvedValueOnce(false)
      .mockImplementationOnce(async (_id, viewer) => viewer("id").unlockToken === "token");
    const denied = await readMedia(request, "media");
    expect(denied.status).toBe(404);
    expect(storageGet).not.toHaveBeenCalled();
    storageGet.mockResolvedValue(Buffer.from("hello"));
    const ok = await readMedia(request, "media");
    expect(ok.status).toBe(206);
    expect(ok.headers.get("cache-control")).toBe("private, no-store");
    expect(ok.headers.has("etag")).toBe(false);
    expect(await ok.text()).toBe("he");
  });
  it("serves public media with CDN-friendly cache headers and ETag revalidation", async () => {
    storageGet.mockClear().mockResolvedValue(Buffer.from("png-bytes"));
    const res = await readMedia(new Request(baseUrl), "public-media");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
    expect(res.headers.get("etag")).toBe('"sha"');

    storageGet.mockClear();
    storageOpenStream.mockClear();
    const headRes = await readMedia(new Request(baseUrl, { method: "HEAD" }), "public-media");
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get("content-length")).toBe("9");
    expect(storageOpenStream).not.toHaveBeenCalled();

    const htmlMedia = await readMedia(new Request(baseUrl), "html-media");
    expect(htmlMedia.status).toBe(200);
    expect(htmlMedia.headers.get("content-type")).toBe("application/octet-stream");
    expect(htmlMedia.headers.get("content-disposition")).toContain("attachment;");

    storageGet.mockClear();
    const cached = await readMedia(
      new Request(baseUrl, { headers: { "if-none-match": '"sha"' } }),
      "public-media",
    );
    expect(cached.status).toBe(304);
    expect(storageGet).toHaveBeenCalledOnce();
    for (const range of ["bytes=1-2", "bytes=99-"]) {
      const head = await readMedia(
        new Request(baseUrl, { method: "HEAD", headers: { range } }),
        "public-media",
      );
      expect(head.status).toBe(200);
      expect(head.headers.get("content-length")).toBe("9");
      expect(head.body).toBeNull();
    }
    storageGet.mockResolvedValueOnce(undefined);
    expect(
      (
        await readMedia(
          new Request(baseUrl, { headers: { "if-none-match": '"sha"' } }),
          "public-media",
        )
      ).status,
    ).toBe(404);
  });
  it("rechecks access when a formerly public ETag is presented", async () => {
    canReadMedia.mockResolvedValueOnce(false);
    openRead.mockClear();
    const denied = await readMedia(
      new Request(baseUrl, { headers: { "if-none-match": '"sha"' } }),
      "media",
    );
    expect(denied.status).toBe(404);
    expect(openRead).not.toHaveBeenCalled();
  });
  it("returns an unsatisfied range only for GET", async () => {
    storageGet.mockResolvedValue(Buffer.from("hello"));
    const res = await readMedia(
      new Request(baseUrl, { headers: { range: "bytes=9-" } }),
      "public-media",
    );
    expect(res.status).toBe(416);
    expect(res.headers.get("content-range")).toBe("bytes */5");
  });
  it("authorizes private admin session media for full and Range reads", async () => {
    for (const range of [false, true]) {
      const request = new Request(baseUrl, {
        headers: range ? { range: "bytes=0-1" } : {},
      });
      storageGet.mockClear().mockResolvedValue(Buffer.from("hello"));
      getSession.mockResolvedValueOnce({ headers: new Headers(), response: null });
      const unauthorized = await readMedia(request, "media");
      expect(unauthorized.status).toBe(404);
      expect(unauthorized.headers.get("cache-control")).toBe("private, no-store");
      expect(storageGet).not.toHaveBeenCalled();

      getSession.mockResolvedValueOnce({
        headers: new Headers(),
        response: { user: { id: "admin", role: "admin" } },
      });
      const response = await readMedia(request, "media");
      expect(response.status).toBe(range ? 206 : 200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.text()).toBe(range ? "he" : "hello");
    }
  });
});
