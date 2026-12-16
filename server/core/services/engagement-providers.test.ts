import { unlinkSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { LocalStorageProvider, MemoryCacheProvider } from "../index";
import { createRateLimiter } from "../providers/cache/rate-limit";
import { makeDoc, useServiceHarness } from "./test-harness";

const { start, getDataDir } = useServiceHarness("penria-engagement-");

it("tracks deduplicated views with bot filtering, resilient flush retry, and idempotent likes", async () => {
  const app = await start();
  const admin = (await app.repositories.admins.findPrimaryAdmin())!;
  const post = await app.posts.create(admin.id, {
    title: "互动统计",
    slug: "stats-post",
    contentJson: makeDoc(["测试统计"]),
    status: "published",
    excerpt: "",
    allowComments: true,
    pinned: false,
  });

  expect(
    await app.engagement.recordView(post.id, "visitor-1", "198.51.100.1", "Googlebot/2.1"),
  ).toEqual({
    counted: false,
  });
  expect(
    await app.engagement.recordView(
      post.id,
      "visitor-1",
      "198.51.100.2",
      "Mozilla/5.0 Chrome/130.0",
    ),
  ).toEqual({ counted: true });
  expect(
    await app.engagement.recordView(
      post.id,
      "visitor-1",
      "198.51.100.2",
      "Mozilla/5.0 Chrome/130.0",
    ),
  ).toEqual({ counted: false });

  const identity = app.engagement.visitor();
  expect(app.engagement.visitor(identity.cookie)).toEqual({ token: identity.token });
  expect(app.engagement.visitor(identity.token).token).not.toBe(identity.token);
  expect(app.engagement.visitor(`${identity.token}.invalid`).token).not.toBe(identity.token);
  expect(
    await app.engagement.recordView(post.id, identity.token, "198.51.100.2", "Mozilla"),
  ).toEqual({ counted: true });
  expect(
    await app.engagement.recordView(post.id, identity.token, "198.51.100.3", "Mozilla"),
  ).toEqual({ counted: false });
  // Failed flush retains pending counts and succeeds on retry
  const realIncrement = app.repositories.posts.incrementViewsBatch.bind(app.repositories.posts);
  app.repositories.posts.incrementViewsBatch = async () => {
    throw new Error("SQLITE_BUSY");
  };
  await expect(app.engagement.flushViews()).rejects.toThrow("SQLITE_BUSY");
  app.repositories.posts.incrementViewsBatch = realIncrement;
  expect(await app.engagement.flushViews()).toBe(2);
  expect((await app.repositories.posts.findById(post.id))?.viewCount).toBe(2);

  for (let i = 0; i < 120; i++)
    await app.engagement.recordView(post.id, "existing", "198.51.100.4", "Mozilla");
  expect((await app.engagement.recordView(post.id, "new", "198.51.100.4", "Mozilla")).counted).toBe(
    false,
  );
  expect(await app.engagement.setLike(post.id, "visitor-1", true)).toEqual({
    liked: true,
    likeCount: 1,
  });
  expect(await app.engagement.setLike(post.id, "visitor-1", true)).toEqual({
    liked: true,
    likeCount: 1,
  });
  expect(await app.engagement.setLike(post.id, "visitor-2", true)).toEqual({
    liked: true,
    likeCount: 2,
  });
  expect(await app.engagement.setLike(post.id, "visitor-1", false)).toEqual({
    liked: false,
    likeCount: 1,
  });
  expect(await app.engagement.hasLiked(post.id, "visitor-2")).toBe(true);
  expect(await app.engagement.hasLiked(post.id, "visitor-1")).toBe(false);
});

it("streams the original open file after unlink and replacement", async () => {
  const dataDir = getDataDir();
  const storage = new LocalStorageProvider(dataDir);
  await storage.put("asset", Buffer.from("first"));
  const file = await storage.openRead("asset", (size) => {
    unlinkSync(join(dataDir, "asset"));
    return { start: 1, end: size - 1 };
  });
  expect(await storage.openRead("asset")).toBeNull();
  await storage.put("asset", Buffer.from("new"));
  expect(await new Response(file?.body).text()).toBe("irst");
  expect(await storage.openRead("asset", () => null)).toEqual({ body: null, size: 3 });
  const next = await storage.openRead("asset");
  await next?.body?.cancel();
});

it("isolates namespace budgets in memory and with a shared store", async () => {
  for (const rate of [createRateLimiter(), createRateLimiter(new MemoryCacheProvider())]) {
    expect((await rate("unlock", "reader", 1, 60000)).allowed).toBe(true);
    expect((await rate("view", "reader", 1, 60000)).allowed).toBe(true);
    expect((await rate("unlock", "reader", 1, 60000)).allowed).toBe(false);
  }
});
