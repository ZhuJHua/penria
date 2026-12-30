import { expect, it } from "vitest";
import { RENDERER_VERSION } from "../../renderer";
import { headless, makeDoc, makePng, useServiceHarness } from "./test-harness";

const { start } = useServiceHarness("penria-posts-");

it("manages dual-state post lifecycle, optimistic CAS, media visibility, two-phase deletion, and create idempotency", async () => {
  const baseUrl = "https://blog.example.com";
  const app = await start({ ...headless, PENRIA_BASE_URL: baseUrl });
  const admin = (await app.repositories.admins.findPrimaryAdmin())!;
  const cat = await app.repositories.taxonomy.createCategory({ name: "写作札记", slug: "writing" });
  const tag = await app.repositories.taxonomy.createTag({ name: "临时标签", slug: "temp-tag" });

  const cover = await app.media.upload({
    buffer: await makePng("crimson", 16, 10),
    originalName: "cover.png",
    mimeType: "image/png",
    uploadedBy: admin.id,
  });
  const bodyMedia = await app.media.upload({
    buffer: await makePng("navy", 10, 10),
    originalName: "body.png",
    mimeType: "image/png",
    uploadedBy: admin.id,
  });
  const posterMedia = await app.media.upload({
    buffer: await makePng("indigo"),
    originalName: "poster.png",
    mimeType: "image/png",
    uploadedBy: admin.id,
  });
  expect(cover.visibility).toBe("private");
  expect(bodyMedia.visibility).toBe("private");

  // Draft stays out of public views/search and keeps media private
  const draft = await app.posts.create(admin.id, {
    title: "第一稿笔记",
    slug: "first-draft",
    excerpt: "初始摘要",
    categoryId: cat.id,
    tags: ["写作", "草稿"],
    coverMediaId: cover.id,
    contentJson: makeDoc(
      ["草稿正文关于手写笔记本"],
      [
        {
          type: "image",
          attrs: { src: `/api/media/${bodyMedia.id}`, mediaId: bodyMedia.id, alt: "插图" },
        },
      ],
    ),
    status: "draft",
    allowComments: true,
    pinned: false,
  });
  expect(draft.effectiveStatus).toBe("draft");
  expect(await app.posts.getPublicBySlug("first-draft")).toBeNull();
  expect((await app.posts.searchPublic("手写笔记本")).results).toHaveLength(0);
  expect((await app.repositories.media.findById(cover.id))?.visibility).toBe("private");

  // Publish renders HTML/TOC, indexes search, and promotes cover + body + same-origin poster media
  const published = await app.posts.publish(draft.id, {
    contentJson: makeDoc(
      ["已发布正文关于手写笔记本"],
      [
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "给明天留一句话" }],
        },
        {
          type: "codeBlock",
          attrs: { language: "ts", filename: "note.ts" },
          content: [{ type: "text", text: "const draft = true;" }],
        },
        {
          type: "image",
          attrs: { src: `../api/media/${bodyMedia.id}`, alt: "插图" },
        },
        {
          type: "video",
          attrs: {
            src: "https://cdn.example.net/clip.mp4",
            poster: `${baseUrl}/api/media/${posterMedia.id}`,
            name: "clip.mp4",
          },
        },
      ],
    ),
  });
  expect(published.effectiveStatus).toBe("published");
  expect(published.hasUnpublishedChanges).toBe(false);
  expect(published.contentHtml).toContain("--shiki-token-keyword");
  expect(published.toc).toEqual([{ id: "给明天留一句话", level: 2, text: "给明天留一句话" }]);
  for (const id of [cover.id, bodyMedia.id, posterMedia.id]) {
    expect((await app.repositories.media.findById(id))?.visibility).toBe("public");
    await expect(app.media.delete(id)).rejects.toMatchObject({ code: "media_in_use", status: 409 });
  }
  expect((await app.posts.searchPublic("手写笔记本")).results.map((r) => r.slug)).toEqual([
    "first-draft",
  ]);

  // Saving drafts on a published post keeps live post & search untouched and preserves explicit nulls
  const edited = await app.posts.saveDraft(published.id, {
    title: "修改后的草稿标题",
    slug: "",
    coverMediaId: null,
    categoryId: null,
    allowComments: false,
    contentJson: makeDoc(["秘密未发布修改"]),
    expectedDraftVersion: published.draftVersion,
  });
  expect(edited.hasUnpublishedChanges).toBe(true);
  expect(edited.title).toBe("第一稿笔记");
  expect(edited.draftSnapshot).toMatchObject({
    title: "修改后的草稿标题",
    coverMediaId: null,
    categoryId: null,
    allowComments: false,
  });
  expect((await app.posts.getPublicBySlug("first-draft"))?.title).toBe("第一稿笔记");
  expect((await app.posts.searchPublic("秘密未发布修改")).results).toHaveLength(0);

  const partialTitle = await app.posts.saveDraft(published.id, { title: "仅改标题" });
  expect(partialTitle.draftSnapshot?.coverMediaId).toBeNull();
  expect(partialTitle.draftSnapshot?.categoryId).toBeNull();

  // Quick-pinning bumps both live version and draftVersion; stale editors fail with 409
  await expect(
    app.posts.saveDraft(published.id, {
      pinned: true,
      expectedVersion: published.version,
      expectedDraftVersion: edited.draftVersion,
    }),
  ).rejects.toMatchObject({ code: "draft_conflict", status: 409 });

  const pinned = await app.posts.saveDraft(published.id, {
    pinned: true,
    expectedVersion: published.version,
    expectedDraftVersion: partialTitle.draftVersion,
  });
  expect(pinned.pinned).toBe(true);
  expect(pinned.version).toBe(published.version + 1);
  expect(pinned.draftVersion).toBe(partialTitle.draftVersion + 1);

  await expect(
    app.posts.saveDraft(published.id, {
      title: "stale",
      expectedVersion: published.version,
      expectedDraftVersion: pinned.draftVersion,
    }),
  ).rejects.toMatchObject({ code: "version_conflict", status: 409 });

  await expect(
    app.posts.publish(published.id, {
      contentJson: makeDoc(["旧标签页内容"]),
      expectedVersion: pinned.version,
      expectedDraftVersion: partialTitle.draftVersion,
    }),
  ).rejects.toMatchObject({ code: "draft_conflict", status: 409 });

  // Stale media reference fails fast with 409 stale_media
  await expect(
    app.posts.saveDraft(published.id, {
      contentJson: makeDoc(
        ["坏图片"],
        [
          {
            type: "image",
            attrs: { src: "/api/media/01ARZ3NDEKTSV4RRFFQ69G5FAV", alt: "missing" },
          },
        ],
      ),
    }),
  ).rejects.toMatchObject({ code: "stale_media", status: 409 });

  // Publishing with empty slug keeps the live slug; unreferenced media drops back to private
  const republished = await app.posts.publish(published.id, {
    contentJson: makeDoc(["第二版公开正文"]),
    expectedVersion: pinned.version,
    expectedDraftVersion: pinned.draftVersion,
  });
  expect(republished.slug).toBe("first-draft");
  expect(republished.hasUnpublishedChanges).toBe(false);
  expect((await app.posts.searchPublic("第二版公开正文")).results).toHaveLength(1);
  for (const id of [cover.id, bodyMedia.id, posterMedia.id])
    expect((await app.repositories.media.findById(id))?.visibility).toBe("private");

  // Two-phase media delete retries cleanly after transient storage error and blocks upload revival
  const realDelete = app.storage.delete.bind(app.storage);
  let failOnce = true;
  app.storage.delete = async (key) => {
    if (failOnce) {
      failOnce = false;
      throw new Error("EIO: transient storage failure");
    }
    return realDelete(key);
  };
  await expect(app.media.delete(posterMedia.id)).rejects.toThrow("EIO");
  expect((await app.repositories.media.findById(posterMedia.id))?.status).toBe("deleting");
  expect((await app.media.list()).some((m) => m.id === posterMedia.id)).toBe(false);
  await expect(
    app.media.upload({
      buffer: await makePng("indigo"),
      originalName: "poster.png",
      mimeType: "image/png",
      uploadedBy: admin.id,
    }),
  ).rejects.toMatchObject({ code: "media_deleting", status: 409 });
  expect(await app.media.delete(posterMedia.id)).toBe(true);
  expect(await app.repositories.media.findById(posterMedia.id)).toBeUndefined();
  app.storage.delete = realDelete;

  // Discard draft clears snapshot on published post; withdrawing clears deleted categoryId cleanly
  const withDeletedCat = await app.posts.saveDraft(published.id, {
    title: "待放弃",
    categoryId: cat.id,
  });
  const cleared = await app.posts.discardDraft(published.id, {
    expectedStatus: "published",
    expectedVersion: withDeletedCat.version,
    expectedDraftVersion: withDeletedCat.draftVersion,
  });
  expect(cleared).toMatchObject({ deleted: false, post: { draftSnapshot: null } });

  await app.posts.saveDraft(published.id, { categoryId: cat.id });
  await app.repositories.taxonomy.deleteCategory(cat.id);
  const withdrawn = await app.posts.withdraw(published.id);
  expect(withdrawn).toMatchObject({ status: "draft", categoryId: null });
  expect(await app.posts.getPublicBySlug("first-draft")).toBeNull();
  expect((await app.posts.searchPublic("第二版公开正文")).results).toHaveLength(0);

  // Stale tag on publish rolls back atomically; CAS discardDraft prevents deleting already-published post
  const staleTagDraft = await app.posts.create(admin.id, {
    title: "引用已删标签",
    slug: "stale-tag-post",
    excerpt: "",
    coverMediaId: cover.id,
    tagIds: [tag.id],
    contentJson: makeDoc(["草稿"]),
    status: "draft",
    allowComments: true,
    pinned: true,
  });
  await app.repositories.taxonomy.deleteTag(tag.id);
  await expect(app.posts.publish(staleTagDraft.id, { tagIds: [tag.id] })).rejects.toMatchObject({
    code: "stale_tags",
    status: 409,
  });
  expect((await app.repositories.posts.findById(staleTagDraft.id))?.status).toBe("draft");
  expect((await app.repositories.media.findById(cover.id))?.visibility).toBe("private");

  const racePublished = await app.posts.publish(staleTagDraft.id, { tagIds: [] });
  expect(racePublished.pinned).toBe(true);
  await expect(
    app.posts.discardDraft(staleTagDraft.id, {
      expectedStatus: "draft",
      expectedVersion: staleTagDraft.version,
      expectedDraftVersion: staleTagDraft.draftVersion,
    }),
  ).rejects.toMatchObject({ status: 409 });

  // Post creation idempotency replays retries, rejects mismatches/long keys, and stays reserved after delete
  const idemPayload = {
    title: "首稿",
    excerpt: "",
    contentJson: makeDoc(["第一句"]),
    status: "draft" as const,
    allowComments: true,
    pinned: false,
  };
  const created = await app.posts.createWithIdempotency(admin.id, idemPayload, "idem-key-1");
  expect(created.replayed).toBe(false);
  const replayed = await app.posts.createWithIdempotency(admin.id, idemPayload, "idem-key-1");
  expect(replayed).toMatchObject({ replayed: true, post: { id: created.post.id } });
  await expect(
    app.posts.createWithIdempotency(
      admin.id,
      { ...idemPayload, title: "修改后的新草稿" },
      "idem-key-1",
    ),
  ).rejects.toMatchObject({ code: "idempotency_mismatch", status: 409 });
  await expect(
    app.posts.createWithIdempotency(admin.id, idemPayload, "k".repeat(129)),
  ).rejects.toMatchObject({ code: "invalid_idempotency_key", status: 400 });
  await app.posts.delete(created.post.id);
  await expect(
    app.posts.createWithIdempotency(admin.id, idemPayload, "idem-key-1"),
  ).rejects.toMatchObject({ code: "idempotency_deleted", status: 409 });
});

it("manages scheduled posts, due reconciliation, admin liveSlug, front-page pagination, and neighbors", async () => {
  const app = await start();
  const admin = (await app.repositories.admins.findPrimaryAdmin())!;
  const cover = await app.media.upload({
    buffer: await makePng("royalblue"),
    originalName: "sched.png",
    mimeType: "image/png",
    uploadedBy: admin.id,
  });

  // requireFuture rejects past/missing timestamps while omitting it allows backdating
  const draft = await app.posts.create(admin.id, {
    title: "排期检查",
    slug: "scheduled-check",
    excerpt: "",
    contentJson: makeDoc(["草稿正文"]),
    status: "draft",
    allowComments: true,
    pinned: false,
  });
  const pastIso = new Date(Date.now() - 60_000).toISOString();
  await expect(
    app.posts.publish(draft.id, { publishedAt: pastIso, requireFuture: true }),
  ).rejects.toMatchObject({ code: "schedule_time_past", status: 400 });
  await expect(app.posts.publish(draft.id, { requireFuture: true })).rejects.toMatchObject({
    code: "schedule_time_past",
    status: 400,
  });

  const publishAt = new Date(Date.now() + 60_000);
  const scheduled = await app.posts.publish(draft.id, {
    coverMediaId: cover.id,
    publishedAt: publishAt.toISOString(),
    requireFuture: true,
    pinned: true,
  });
  expect(scheduled.effectiveStatus).toBe("scheduled");
  expect(await app.posts.getPublicBySlug("scheduled-check")).toBeNull();
  expect((await app.posts.getFrontPage()).totalPosts).toBe(0);
  expect((await app.posts.getPublishedStats()).totalPosts).toBe(0);
  expect((await app.posts.getPublicArchives()).groups).toHaveLength(0);
  expect((await app.repositories.media.findById(cover.id))?.visibility).toBe("private");

  // Stale schedule withdrawal is rejected; valid withdrawal preserves latest saved manuscript
  const newContent = makeDoc(["最新草稿"]);
  const saved = await app.posts.saveDraft(scheduled.id, {
    title: "修改后的排期标题",
    contentJson: newContent,
  });
  await expect(
    app.posts.withdraw(scheduled.id, {
      expectedVersion: scheduled.version,
      expectedDraftVersion: scheduled.draftVersion,
    }),
  ).rejects.toMatchObject({ code: "conflict", status: 409 });
  expect(
    await app.posts.withdraw(saved.id, {
      expectedVersion: saved.version,
      expectedDraftVersion: saved.draftVersion,
    }),
  ).toMatchObject({
    status: "draft",
    title: "修改后的排期标题",
    contentJson: newContent,
    publishedAt: null,
    pinned: false,
    draftSnapshot: null,
  });

  // Re-schedule and verify reconcileScheduledIfDue promotes media once due
  const rescheduled = await app.posts.publish(saved.id, {
    coverMediaId: cover.id,
    publishedAt: publishAt.toISOString(),
    requireFuture: true,
  });
  expect(await app.posts.reconcileScheduledIfDue(new Date(publishAt.getTime() - 1000))).toBe(false);
  expect((await app.repositories.media.findById(cover.id))?.visibility).toBe("private");
  expect(await app.posts.reconcileScheduledIfDue(new Date(publishAt.getTime() + 1000))).toBe(true);
  expect((await app.repositories.media.findById(cover.id))?.visibility).toBe("public");
  expect(await app.posts.reconcileScheduledIfDue(new Date(publishAt.getTime() + 2000))).toBe(false);

  // Backdating without requireFuture publishes immediately
  await app.posts.publish(rescheduled.id, { publishedAt: pastIso });
  await app.posts.saveDraft(rescheduled.id, { slug: "draft-renamed-slug" });

  const adminList = await app.posts.listAdmin();
  expect(adminList.posts.find((p) => p.id === rescheduled.id)).toMatchObject({
    slug: "draft-renamed-slug",
    liveSlug: "scheduled-check",
    effectiveStatus: "published",
    hasUnpublishedChanges: true,
  });
  await app.posts.delete(rescheduled.id);

  // Front-page lead (pinned wins), briefs, recent pagination, and neighbors
  for (let i = 1; i <= 7; i++) {
    await app.posts.create(admin.id, {
      title: `文章 ${i}`,
      slug: `post-${i}`,
      contentJson: makeDoc([`正文 ${i}`]),
      status: "published",
      publishedAt: new Date(Date.now() - (10 - i) * 60_000).toISOString(),
      excerpt: "",
      allowComments: true,
      pinned: i === 2,
    });
  }
  const page1 = await app.posts.getFrontPage({ page: 1, pageSize: 2 });
  const page2 = await app.posts.getFrontPage({ page: 2, pageSize: 2 });
  expect(page1.totalPosts).toBe(7);
  expect(page1.lead?.slug).toBe("post-2");
  expect(page1.briefs).toHaveLength(3);
  expect(page1.recent).toHaveLength(2);
  expect(page1.pagination).toEqual({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
  expect(page2.recent).toHaveLength(1);
  expect(page2.pagination).toEqual({ page: 2, pageSize: 2, total: 3, totalPages: 2 });

  const detail = (await app.posts.getPublicBySlug("post-4"))!;
  expect(detail.neighbors.prev?.slug).toBe("post-3");
  expect(detail.neighbors.next?.slug).toBe("post-5");
});

it("generates post slugs via short-id or monotonic sequence and enforces ASCII overrides", async () => {
  const app = await start();
  const admin = (await app.repositories.admins.findPrimaryAdmin())!;

  expect((await app.settings.get()).slugStrategy).toBe("short-id");
  const cnDraft = await app.posts.create(admin.id, {
    title: "关于写作与排版的随笔",
    excerpt: "",
    contentJson: makeDoc(["正文"]),
    status: "draft",
    allowComments: true,
    pinned: false,
  });
  expect(cnDraft.slug).toMatch(/^[abcdefghjkmnpqrstuvwxyz23456789]{8}$/);
  expect((await app.posts.saveDraft(cnDraft.id, { slug: "", title: "更新标题" })).slug).toBe(
    cnDraft.slug,
  );

  await app.settings.update({ slugStrategy: "sequence" });
  const seq1 = await app.posts.create(admin.id, {
    title: "一",
    excerpt: "",
    contentJson: makeDoc(["一"]),
    status: "published",
    allowComments: true,
    pinned: false,
  });
  const seq2 = await app.posts.create(admin.id, {
    title: "二",
    excerpt: "",
    contentJson: makeDoc(["二"]),
    status: "draft",
    allowComments: true,
    pinned: false,
  });
  expect([seq1.slug, seq2.slug]).toEqual(["1", "2"]);
  await app.posts.delete(seq2.id);
  const seq3 = await app.posts.create(admin.id, {
    title: "三",
    excerpt: "",
    contentJson: makeDoc(["三"]),
    status: "draft",
    allowComments: true,
    pinned: false,
  });
  expect(seq3.slug).toBe("3");

  await app.posts.create(admin.id, {
    title: "十",
    slug: "10",
    excerpt: "",
    contentJson: makeDoc(["十"]),
    status: "draft",
    allowComments: true,
    pinned: false,
  });
  const seq11 = await app.posts.create(admin.id, {
    title: "十一",
    excerpt: "",
    contentJson: makeDoc(["十一"]),
    status: "draft",
    allowComments: true,
    pinned: false,
  });
  expect(seq11.slug).toBe("11");
  expect("__post_slug_seq" in (await app.settings.get())).toBe(false);

  const custom = await app.posts.create(admin.id, {
    title: "自定义",
    slug: "Custom-Editorial",
    excerpt: "",
    contentJson: makeDoc(["自定义"]),
    status: "published",
    allowComments: true,
    pinned: false,
  });
  expect(custom.slug).toBe("custom-editorial");
  await expect(
    app.posts.create(admin.id, {
      title: "非法",
      slug: "中文-链接",
      excerpt: "",
      contentJson: makeDoc(["非法"]),
      status: "draft",
      allowComments: true,
      pinned: false,
    }),
  ).rejects.toMatchObject({ code: "invalid_slug", status: 400 });
  await expect(app.posts.saveDraft(custom.id, { slug: "bad slug!" })).rejects.toMatchObject({
    code: "invalid_slug",
    status: 400,
  });
});

it("refreshes outdated post and page HTML on startup without modifying editorial versions", async () => {
  const app = await start();
  const authorId = (await app.repositories.admins.findPrimaryAdmin())!.id;
  const contentJson = makeDoc(
    ["$$x^2$$"],
    [{ type: "image", attrs: { src: "mailto:test@example.org", alt: "old" } }],
  );
  const post = await app.repositories.posts.create({
    authorId,
    title: "Old",
    slug: "old",
    status: "published",
    contentJson,
    rendererVersion: "v1",
  });
  const page = await app.repositories.pages.create({
    authorId,
    title: "Old",
    slug: "old",
    status: "published",
    contentJson,
    contentHtml: '<img src="mailto:test@example.org">',
    rendererVersion: "v4",
    publishedAt: new Date(),
    showInNav: false,
    allowComments: false,
    navOrder: 0,
    tocJson: [],
  });
  const peer = await start();
  for (const row of [
    await peer.repositories.posts.findById(post.id),
    await peer.repositories.pages.getById(page.id),
  ]) {
    expect(row).toMatchObject({ version: 1, rendererVersion: RENDERER_VERSION });
    expect(row?.contentHtml).toContain("katex-display");
    expect(row?.contentHtml).not.toContain("mailto:");
  }
  expect(await peer.posts.rerenderOutdatedDocuments(1)).toBe(0);
});

it("caches public archives and invalidates on publish and delete", async () => {
  const app = await start();
  const admin = (await app.repositories.admins.findPrimaryAdmin())!;
  const first = await app.posts.create(admin.id, {
    title: "Archive One",
    slug: "archive-one",
    excerpt: "",
    contentJson: makeDoc(["Body"]),
    status: "published",
    allowComments: true,
    pinned: false,
  });

  const snap1 = await app.posts.getPublicArchives();
  const snap2 = await app.posts.getPublicArchives();
  // Same cached response reference until a publication mutation clears readCache.
  expect(snap2).toBe(snap1);
  expect(snap1.groups.flatMap((g) => g.posts).map((p) => p.slug)).toEqual(["archive-one"]);

  const second = await app.posts.create(admin.id, {
    title: "Archive Two",
    slug: "archive-two",
    excerpt: "",
    contentJson: makeDoc(["Body 2"]),
    status: "published",
    allowComments: true,
    pinned: false,
  });
  const snap3 = await app.posts.getPublicArchives();
  expect(snap3).not.toBe(snap1);
  expect(snap3.groups.flatMap((g) => g.posts).map((p) => p.slug)).toEqual([
    "archive-two",
    "archive-one",
  ]);

  await app.posts.delete(second.id);
  const snap4 = await app.posts.getPublicArchives();
  expect(snap4.groups.flatMap((g) => g.posts).map((p) => p.slug)).toEqual(["archive-one"]);
  await app.posts.delete(first.id);
});

it("manages article revision history end-to-end without blocking media deletion and preserves staged draft settings on restore", async () => {
  const baseUrl = "https://blog.example.com";
  const app = await start({ ...headless, PENRIA_BASE_URL: baseUrl });
  const admin = (await app.repositories.admins.findPrimaryAdmin())!;
  const cat = await app.repositories.taxonomy.createCategory({ name: "随笔", slug: "essays" });
  const tagKeep = await app.repositories.taxonomy.createTag({ name: "保留", slug: "keep" });
  const tagDrop = await app.repositories.taxonomy.createTag({ name: "将删", slug: "drop" });
  const cover = await app.media.upload({
    buffer: await makePng("crimson", 16, 10),
    originalName: "rev-cover.png",
    mimeType: "image/png",
    uploadedBy: admin.id,
  });
  const bodyImg = await app.media.upload({
    buffer: await makePng("navy", 10, 10),
    originalName: "rev-body.png",
    mimeType: "image/png",
    uploadedBy: admin.id,
  });

  // Publish V1 referencing cover, bodyImg, cat, tagKeep, tagDrop -> creates initial publish revision
  const v1 = await app.posts.create(admin.id, {
    title: "第一版标题",
    slug: "history-article",
    excerpt: "第一版摘要",
    coverMediaId: cover.id,
    categoryId: cat.id,
    tagIds: [tagDrop.id, tagKeep.id],
    contentJson: makeDoc(
      ["第一版正文"],
      [
        {
          type: "image",
          attrs: { src: `/api/media/${bodyImg.id}`, mediaId: bodyImg.id, alt: "图" },
        },
      ],
    ),
    status: "published",
    visibility: "public",
    accessPassword: "live-password",
    allowComments: true,
    pinned: false,
  });

  const list1 = await app.posts.listRevisions(v1.id);
  expect(list1.hasMore).toBe(false);
  expect(list1.revisions).toHaveLength(1);
  expect(list1.revisions[0]).toMatchObject({ reason: "publish", title: "第一版标题", label: null });
  const v1RevId = list1.revisions[0]!.id;

  // Publish V2 removing cover & inline media -> media is no longer blocked by V1 revision!
  const v2 = await app.posts.publish(v1.id, {
    title: "第二版标题",
    excerpt: "第二版摘要",
    coverMediaId: null,
    categoryId: null,
    tagIds: [],
    contentJson: makeDoc(["第二版纯文本正文"]),
    expectedVersion: v1.version,
    expectedDraftVersion: v1.draftVersion,
  });
  expect((await app.posts.listRevisions(v2.id)).revisions.map((r) => r.reason)).toEqual([
    "publish",
    "publish",
  ]);

  expect(await app.media.delete(cover.id)).toBe(true);
  expect(await app.media.delete(bodyImg.id)).toBe(true);
  await app.repositories.taxonomy.deleteCategory(cat.id);
  await app.repositories.taxonomy.deleteTag(tagDrop.id);

  // Reading V1 revision detail shows raw IDs alongside null/filtered resolved relations
  const v1Detail = await app.posts.getRevision(v2.id, v1RevId);
  expect(v1Detail).toMatchObject({
    id: v1RevId,
    title: "第一版标题",
    excerpt: "第一版摘要",
    coverMediaId: cover.id,
    cover: null,
    categoryId: cat.id,
    category: null,
    tagIds: [tagKeep.id, tagDrop.id].sort(),
  });
  expect(v1Detail.tags.map((t) => t.id)).toEqual([tagKeep.id]);

  // Create a manual checkpoint (whitespace-only label normalizes to null)
  const manualBlank = await app.posts.createRevision(v2.id, { label: "   " });
  expect(manualBlank).toMatchObject({ reason: "manual", label: null, title: "第二版标题" });
  const manualNamed = await app.posts.createRevision(v2.id, { label: "发版前备份" });
  expect(manualNamed).toMatchObject({ reason: "manual", label: "发版前备份", title: "第二版标题" });

  // Stage unpublished slug, visibility, password removal, and allowComments before restoring V1
  const staged = await app.posts.saveDraft(v2.id, {
    slug: "staged-next-slug",
    visibility: "unlisted",
    accessPassword: null,
    allowComments: false,
    expectedVersion: v2.version,
    expectedDraftVersion: v2.draftVersion,
  });
  expect(staged.passwordProtected).toBe(true);
  expect(staged.draftPasswordProtected).toBe(false);

  // Restore V1 into draft: reconciles missing refs, preserves staged settings, keeps live post untouched
  const restored = await app.posts.restoreRevision(v2.id, v1RevId, {
    expectedVersion: staged.version,
    expectedDraftVersion: staged.draftVersion,
  });
  expect(restored.warnings).toEqual({
    droppedCover: true,
    droppedCategory: true,
    droppedTagCount: 1,
    droppedMediaCount: 1,
  });
  expect(restored.post).toMatchObject({
    title: "第二版标题",
    slug: "history-article",
    version: staged.version,
    draftVersion: staged.draftVersion + 1,
    hasUnpublishedChanges: true,
    passwordProtected: true,
    draftPasswordProtected: false,
    draftSnapshot: {
      title: "第一版标题",
      excerpt: "第一版摘要",
      slug: "staged-next-slug",
      visibility: "unlisted",
      allowComments: false,
      coverMediaId: null,
      categoryId: null,
      tagIds: [tagKeep.id],
    },
  });
  expect(restored.post.draftTags.map((t) => t.id)).toEqual([tagKeep.id]);
  expect((await app.posts.getPublicBySlug("history-article", { isAdmin: true }))?.title).toBe(
    "第二版标题",
  );

  // Permanent pre_restore revision was recorded and can be inspected & deleted selectively
  const listAfterRestore = await app.posts.listRevisions(v2.id);
  expect(listAfterRestore.revisions[0]).toMatchObject({
    reason: "pre_restore",
    title: "第二版标题",
  });

  await app.posts.deleteRevision(v2.id, manualBlank.id);
  await expect(app.posts.deleteRevision(v2.id, manualBlank.id)).rejects.toMatchObject({
    code: "revision_not_found",
    status: 404,
  });

  // Soft-deleting the post removes all revisions
  expect(await app.posts.delete(v2.id)).toBe(true);
  await expect(app.posts.listRevisions(v2.id)).rejects.toMatchObject({
    code: "not_found",
    status: 404,
  });
  await expect(app.posts.getRevision(v2.id, v1RevId)).rejects.toMatchObject({
    code: "not_found",
    status: 404,
  });
});
