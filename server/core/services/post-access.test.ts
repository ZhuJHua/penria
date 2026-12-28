import { expect, it, vi } from "vitest";
import { verifyPostPassword } from "../index";
import { makePng, publishedInput, useServiceHarness } from "./test-harness";

const { start } = useServiceHarness("penria-post-access-");

it("gates password-protected, unlisted, and private posts across detail, comments, engagement, media, projections, and search", async () => {
  const app = await start();
  const admin = (await app.repositories.admins.findPrimaryAdmin())!;
  const category = await app.repositories.taxonomy.createCategory({ name: "Notes", slug: "notes" });
  const [tag] = await app.repositories.taxonomy.ensureTags(["notes"]);
  const cover = await app.media.upload({
    buffer: await makePng("green", 10, 10),
    originalName: "green.png",
    mimeType: "image/png",
    uploadedBy: admin.id,
  });

  const post = await app.posts.create(admin.id, {
    ...publishedInput,
    coverMediaId: cover.id,
    accessPassword: "  first-pass ",
  });
  expect(post.passwordProtected).toBe(true);
  expect(JSON.stringify(post)).not.toMatch(/scrypt|first-pass/);

  const row = (await app.repositories.posts.findById(post.id))!;
  expect(row.passwordHash).toMatch(/^scrypt\$131072\$8\$1\$/);
  expect(app.postAccess.resolveAccess(row)).toEqual({ kind: "locked", id: post.id });
  expect(await app.posts.getPublicBySlug(post.slug)).toBeNull();
  expect(await app.posts.resolveBySlug(post.slug)).toEqual({
    kind: "locked",
    id: post.id,
    title: post.title,
    visibility: "public",
  });
  expect(await app.posts.listAllPublicSummaries()).toMatchObject([
    {
      passwordProtected: true,
      excerpt: "",
      cover: null,
      wordCount: 0,
      readingTimeMinutes: 0,
      viewCount: 0,
      likeCount: 0,
      commentCount: 0,
    },
  ]);
  expect(await app.repositories.posts.listFeedPosts(20)).toEqual([]);
  expect(await app.repositories.posts.listSearchDocuments()).toEqual([]);

  expect(await app.postAccess.unlock(post.id, "wrong")).toBeNull();
  const unlock = (await app.postAccess.unlock(post.id, "first-pass"))!;
  const viewer = { unlockToken: unlock.token };
  expect(app.postAccess.resolveAccess(row, viewer, new Date(unlock.expiresAt)).kind).toBe("locked");
  expect(app.postAccess.resolveAccess({ ...row, id: "other" }, viewer).kind).toBe("locked");
  expect(app.postAccess.resolveAccess(row, { unlockToken: `${unlock.token}!` }).kind).toBe(
    "locked",
  );
  expect((await app.posts.getPublicBySlug(post.slug, viewer))?.contentHtml).toContain(
    "secret manuscript",
  );

  // Media, engagement, and comments require a valid unlock token
  expect((await app.repositories.media.findById(cover.id))?.visibility).toBe("private");
  expect(await app.postAccess.canReadMedia(cover.id, () => ({}))).toBe(false);
  expect(await app.postAccess.canReadMedia(cover.id, () => viewer)).toBe(true);
  expect(await app.engagement.setLike(post.id, "visitor", true)).toBeNull();
  expect(
    (await app.engagement.recordView(post.id, "visitor-1", "203.0.113.10", "Mozilla")).counted,
  ).toBe(false);
  expect(await app.engagement.setLike(post.id, "visitor", true, viewer)).toMatchObject({
    liked: true,
  });
  expect(await app.engagement.hasLiked(post.id, "visitor")).toBe(false);
  expect(
    (await app.engagement.recordView(post.id, "visitor-1", "203.0.113.10", "Mozilla", viewer))
      .counted,
  ).toBe(true);

  const commentParams = {
    postId: post.id,
    visitorToken: "guest",
    clientIp: "203.0.113.10",
    input: {
      authorName: "Me",
      contentMd: "Private comment",
      authorEmail: "guest@example.com",
      renderToken: app.comments.issueFormToken(post.id, Date.now() - 10000),
    },
  };
  await expect(app.comments.submit(commentParams)).rejects.toMatchObject({ status: 404 });
  const submitted = await app.comments.submit({ ...commentParams, ...viewer });
  expect(await app.comments.listMinePending(post.id, "guest")).toEqual([]);
  expect(await app.comments.listMinePending(post.id, "guest", viewer)).toHaveLength(1);
  await app.repositories.comments.updateStatus(submitted.comment.id, "approved");
  expect(await app.comments.listPublic(post.id)).toEqual([]);
  expect(await app.comments.listPublic(post.id, viewer)).toHaveLength(1);

  // Staged password changes stay independent of live protection until published
  const draft = await app.posts.saveDraft(post.id, { accessPassword: "second-pass" });
  expect(JSON.stringify(draft.draftSnapshot)).not.toMatch(/second-pass|scrypt|accessPassword/);
  expect(await app.posts.getPublicBySlug(post.slug, viewer)).not.toBeNull();
  await app.posts.publish(post.id);
  expect(await app.posts.getPublicBySlug(post.slug, viewer)).toBeNull();
  expect(await app.postAccess.unlock(post.id, "second-pass")).not.toBeNull();

  await expect(app.posts.publish(post.id, { visibility: "private" })).rejects.toMatchObject({
    code: "invalid_password",
  });
  await app.posts.publish(post.id, { visibility: "private", accessPassword: null });
  expect(await app.posts.getPublicBySlug(post.slug, viewer)).toBeNull();
  expect(await app.posts.getPublicBySlug(post.slug, { isAdmin: true })).toMatchObject({
    visibility: "private",
  });
  expect(await app.posts.listAllPublicSummaries()).toEqual([]);
  await app.posts.delete(post.id);

  // Restricted posts stay out of navigation, taxonomy, archive, feeds, and search; failed removal retries cleanly
  const tagged = {
    ...publishedInput,
    slug: "public-chronicle",
    categoryId: category.id,
    tagIds: [tag!.id],
  };
  const visible = await app.posts.create(admin.id, tagged);
  await app.posts.syncSearch();
  expect(await app.search.search("Chronicle")).toEqual([visible.id]);

  for (const visibility of ["private", "unlisted"] as const) {
    const other = await app.posts.create(admin.id, { ...tagged, slug: visibility, visibility });
    expect((await app.posts.resolveBySlug(other.slug)).kind).toBe(
      visibility === "private" ? "missing" : "readable",
    );
    expect(await app.repositories.posts.findPublishedSummariesByIds([other.id])).toEqual([]);
  }
  expect(await app.repositories.posts.findNeighbors(visible.id)).toEqual({
    prev: null,
    next: null,
  });
  expect((await app.posts.getFrontPage()).totalPosts).toBe(1);
  expect((await app.posts.getPublicArchives()).groups.flatMap((g) => g.posts)).toMatchObject([
    { slug: visible.slug },
  ]);
  expect((await app.posts.listPublicByCategorySlug(category.slug))?.posts).toMatchObject([
    { id: visible.id },
  ]);
  expect((await app.posts.listPublicByTagSlug(tag!.slug))?.posts).toMatchObject([
    { id: visible.id },
  ]);
  expect((await app.taxonomy.getPublic()).tags).toMatchObject([{ postCount: 1 }]);

  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(app.search, "remove").mockRejectedValueOnce(new Error("offline"));
  await app.posts.publish(visible.id, { visibility: "unlisted" });
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
  expect(await app.repositories.posts.pendingSearch(10)).toHaveLength(1);
  expect((await app.posts.searchPublic("Chronicle")).results).toEqual([]);
  expect((await app.taxonomy.getPublic()).tags).toEqual([]);
  await app.posts.syncSearch();
  expect(await app.search.search("Chronicle")).toEqual([]);

  // Scheduled release protection stays separate from staged draft protection changes
  const scheduled = await app.posts.create(admin.id, {
    ...publishedInput,
    slug: "scheduled-locked",
    publishedAt: new Date(Date.now() + 3_600_000).toISOString(),
    accessPassword: "release",
  });
  await app.posts.saveDraft(scheduled.id, { accessPassword: null, visibility: "private" });
  expect((await app.posts.listAdmin({ status: "scheduled" })).posts[0]).toMatchObject({
    visibility: "public",
    passwordProtected: true,
    draftVisibility: "private",
    draftPasswordProtected: false,
    hasProtectionChanges: true,
  });
}, 15000);

it("refuses overload before charging an unlock attempt", async () => {
  const hash = `scrypt$131072$8$1$salt$${Buffer.alloc(32).toString("base64url")}`;
  const gate = Promise.withResolvers<void>();
  const occupied = Array.from({ length: 18 }, () =>
    verifyPostPassword("pass", hash, async () => {
      await gate.promise;
      throw new Error("release");
    }),
  );
  const charge = vi.fn();
  try {
    await expect(verifyPostPassword("pass", hash, charge)).rejects.toMatchObject({
      code: "service_busy",
      retryAfter: 5,
    });
    expect(charge).not.toHaveBeenCalled();
  } finally {
    gate.resolve();
    await Promise.allSettled(occupied);
  }
});
