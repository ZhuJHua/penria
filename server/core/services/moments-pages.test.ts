import { expect, it } from "vitest";
import { makeDoc, makePng, useServiceHarness } from "./test-harness";

const { start } = useServiceHarness("penria-moments-pages-");

it("reconciles shared Moment and Page media, timeline tags, and page guestbook comments", async () => {
  const app = await start();
  const admin = (await app.repositories.admins.findPrimaryAdmin())!;
  const image = await app.media.upload({
    buffer: await makePng("blue", 10, 10),
    originalName: "blue.png",
    mimeType: "image/png",
    uploadedBy: admin.id,
  });
  const src = `/api/media/${image.id}`;
  const visibility = async () => (await app.repositories.media.findById(image.id))?.visibility;

  // Moments visibility, optimistic conflict, pinning, and exact tag filtering
  const note = await app.moments.create(admin.id, {
    contentMd: `![蓝天](${src})`,
    tags: [" 天气 "],
    visibility: "private",
  });
  expect(note.contentHtml).toContain('loading="lazy"');
  expect(await app.moments.listPublic({ page: 1, pageSize: 20 })).toEqual({
    items: [],
    hasNext: false,
  });
  expect(
    await app.moments
      .listPublic({ page: 1, pageSize: 20 }, { isAdmin: true })
      .then((page) => page.items),
  ).toHaveLength(1);
  expect(await app.moments.hasPublicMoments()).toBe(false);
  expect(await app.moments.listDistinctPublicTags()).toEqual([]);
  expect(await visibility()).toBe("private");
  await expect(app.repositories.media.markDeletingIfUnusedAtomic(image.id)).rejects.toMatchObject({
    code: "media_in_use",
  });

  const current = await app.moments.update(note.id, {
    expectedUpdatedAt: note.updatedAt,
    visibility: "public",
    pinned: true,
  });
  await expect(
    app.moments.update(note.id, { expectedUpdatedAt: note.updatedAt, contentMd: "stale" }),
  ).rejects.toMatchObject({ status: 409, code: "moment_conflict" });
  expect(current).toMatchObject({ pinned: true, visibility: "public" });
  await app.moments.create(admin.id, { contentMd: "ordinary", tags: ["天气预报"] });
  expect(await app.moments.hasPublicMoments()).toBe(true);
  expect((await app.moments.listPublic({ page: 1, pageSize: 1 })).items[0]?.id).toBe(note.id);
  expect((await app.moments.listPublic({ page: 1, pageSize: 1 })).hasNext).toBe(true);
  expect((await app.moments.listPublic({ page: 10000, pageSize: 1 })).hasNext).toBe(false);
  const { items: filtered } = await app.moments.listPublic({ tag: "天气", page: 1, pageSize: 20 });
  expect(filtered).toHaveLength(1);
  expect(filtered[0]).not.toHaveProperty("contentMd");
  expect(await app.moments.listDistinctPublicTags()).toContain("天气");
  expect(await visibility()).toBe("public");

  // Standalone pages: shared media, nav order, version conflict, and target-scoped guestbook comments
  const pageInput = {
    slug: "message",
    title: "Guestbook",
    showInNav: true,
    allowComments: true,
    contentJson: makeDoc(["$x$"], [{ type: "image", attrs: { src, alt: "blue" } }]),
  };
  const page = await app.pages.create(admin.id, pageInput);
  expect(await app.pages.getPublicBySlug(page.slug)).toBeNull();
  expect(await app.pages.listNavPages()).toEqual([]);
  await expect(app.pages.create(admin.id, pageInput)).rejects.toMatchObject({
    code: "slug_conflict",
  });

  await app.pages.update(page.id, {
    status: "published",
    navOrder: 2,
    expectedVersion: page.version,
  });
  await expect(
    app.pages.update(page.id, { title: "Stale", expectedVersion: page.version }),
  ).rejects.toMatchObject({ code: "version_conflict" });
  await app.pages.create(admin.id, {
    ...pageInput,
    slug: "sponsor",
    navOrder: 1,
    status: "published",
  });
  expect((await app.pages.listNavPages()).map((row) => row.slug)).toEqual(["sponsor", "message"]);

  const visible = await app.pages.getPublicBySlug(page.slug);
  expect(visible?.contentHtml).toContain("katex");
  expect(visible).not.toHaveProperty("contentJson");

  // Deleting the moment keeps shared media public while published page still references it
  await app.moments.delete(note.id);
  expect(await visibility()).toBe("public");

  const target = { kind: "page" as const, id: page.id };
  const token = app.comments.issueFormToken(target, Date.now() - 10000);
  expect(app.comments.verifyFormToken(page.id, token)).toBe("invalid");
  const guest = {
    target,
    clientIp: "203.0.113.8",
    visitorToken: "guest",
    input: {
      authorName: "Guest",
      authorEmail: "guest@example.com",
      contentMd: "Hello!",
      renderToken: token,
    },
  };
  const { comment } = await app.comments.submit(guest);
  expect(comment).toMatchObject({
    targetKind: "page",
    targetId: page.id,
    postId: null,
    pageId: page.id,
  });
  expect((await app.comments.listAdmin({ pageId: page.id })).comments).toMatchObject([
    { targetKind: "page", targetTitle: "Guestbook", targetSlug: "message" },
  ]);
  await app.comments.replyAsAuthor(comment.id, admin, { contentMd: "Welcome" });
  expect(await app.comments.listPublic(target)).toHaveLength(2);

  await app.pages.update(page.id, { allowComments: false });
  await expect(app.comments.submit(guest)).rejects.toMatchObject({ code: "comments_closed" });
  await expect(
    app.comments.replyAsAuthor(comment.id, admin, { contentMd: "After close" }),
  ).rejects.toMatchObject({ code: "comments_closed" });

  await app.pages.update(page.id, { status: "draft" });
  expect(await app.comments.listPublic(target)).toEqual([]);
  await expect(app.comments.submit(guest)).rejects.toMatchObject({ status: 404 });
});
