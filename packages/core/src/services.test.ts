import { mkdtempSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RENDERER_VERSION } from "@penria/editor/renderer";
import type { TiptapDoc } from "@penria/schema";
import sharp from "sharp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  bootstrapPenria,
  CLIENT_IP_HEADER,
  CommentError,
  LocalStorageProvider,
  MemoryCacheProvider,
  verifyPostPassword,
} from "./index";
import { createRateLimiter } from "./providers/cache/rate-limit";

let dataDir: string;
const instances: Awaited<ReturnType<typeof bootstrapPenria>>[] = [];

const credentials = {
  name: "Editor",
  email: "owner@example.com",
  password: "a private passphrase",
};
const headless = {
  PENRIA_ADMIN_EMAIL: credentials.email,
  PENRIA_ADMIN_PASSWORD: credentials.password,
};

function makeDoc(paragraphs: string[], extra: TiptapDoc["content"] = []): TiptapDoc {
  return {
    type: "doc",
    attrs: { v: 3 },
    content: [
      ...paragraphs.map((text) => ({
        type: "paragraph" as const,
        content: [{ type: "text" as const, text }],
      })),
      ...extra,
    ],
  };
}

function makePng(background: string, width = 8, height = 8) {
  return sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer();
}

const publishedInput = {
  title: "Chronicle",
  slug: "chronicle",
  excerpt: "Secret excerpt",
  contentJson: makeDoc(["secret manuscript"]),
  status: "published" as const,
  allowComments: true,
  pinned: false,
};

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "penria-services-"));
});

afterEach(async () => {
  try {
    for (const app of instances.splice(0)) await app.shutdown();
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

async function start(
  env: NodeJS.ProcessEnv = headless,
  options: Parameters<typeof bootstrapPenria>[0] = {},
) {
  const app = await bootstrapPenria({ dataDir, env, ...options });
  instances.push(app);
  return app;
}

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
  expect(await app.posts.getArchive()).toHaveLength(0);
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
  expect(await app.repositories.posts.listPublished()).toEqual([]);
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
  expect((await app.posts.getArchive()).flatMap((g) => g.posts)).toMatchObject([
    { id: visible.id },
  ]);
  expect((await app.posts.listPublicByCategorySlug(category.slug))?.posts).toMatchObject([
    { id: visible.id },
  ]);
  expect((await app.posts.listPublicByTagSlug(tag!.slug))?.posts).toMatchObject([
    { id: visible.id },
  ]);
  expect((await app.getPublicTaxonomy()).tags).toMatchObject([{ postCount: 1 }]);

  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(app.search, "remove").mockRejectedValueOnce(new Error("offline"));
  await app.posts.publish(visible.id, { visibility: "unlisted" });
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
  expect(await app.repositories.posts.pendingSearch(10)).toHaveLength(1);
  expect((await app.posts.searchPublic("Chronicle")).results).toEqual([]);
  expect((await app.getPublicTaxonomy()).tags).toEqual([]);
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

it("enforces comment anti-spam, sliding-window rate limits, moderation, trust, author reply, and idempotency", async () => {
  let turnstileValid = false;
  let onTurnstile: (() => Promise<void> | void) | undefined;
  const app = await start(headless, {
    commentMinSubmitMs: 1000,
    verifyTurnstile: async (token) => {
      await onTurnstile?.();
      return token === "good-turnstile" && turnstileValid;
    },
  });
  const admin = (await app.repositories.admins.findPrimaryAdmin())!;
  const post = await app.posts.create(admin.id, {
    title: "来信测试文章",
    slug: "letters-post",
    contentJson: makeDoc(["欢迎来信"]),
    status: "published",
    excerpt: "",
    allowComments: true,
    pinned: false,
  });

  const now = Date.now();
  const validToken = app.comments.issueFormToken(post.id, now - 5000);
  const fastToken = app.comments.issueFormToken(post.id, now - 100);
  const visitorA = "aB_-".repeat(8);
  const visitorB = "visitor-b-token-12345678901234";

  // Honeypot, min submit time, tampered token, Turnstile failure
  await expect(
    app.comments.submit({
      postId: post.id,
      clientIp: "203.0.113.10",
      visitorToken: visitorA,
      nowMs: now,
      input: {
        authorName: "Bot",
        contentMd: "Hi",
        websiteTrap: "http://spam.test",
        renderToken: validToken,
      },
    }),
  ).rejects.toMatchObject({ code: "spam_detected", status: 400 });

  await expect(
    app.comments.submit({
      postId: post.id,
      clientIp: "203.0.113.10",
      visitorToken: visitorA,
      nowMs: now,
      input: { authorName: "Fast", contentMd: "Hi", renderToken: fastToken },
    }),
  ).rejects.toMatchObject({ code: "submitted_too_fast", status: 400 });

  await expect(
    app.comments.submit({
      postId: post.id,
      clientIp: "203.0.113.10",
      visitorToken: visitorA,
      nowMs: now,
      input: { authorName: "Tamper", contentMd: "Hi", renderToken: "12345.bad" },
    }),
  ).rejects.toMatchObject({ code: "invalid_form_token", status: 400 });

  await expect(
    app.comments.submit({
      postId: post.id,
      clientIp: "203.0.113.11",
      visitorToken: visitorA,
      nowMs: now,
      input: {
        authorName: "Alice",
        contentMd: "First comment",
        renderToken: validToken,
        turnstileToken: "bad-token",
      },
    }),
  ).rejects.toMatchObject({ code: "turnstile_failed", status: 400 });

  // First-time moderation, split public/mine visibility, and masked admin inbox
  turnstileValid = true;
  const first = await app.comments.submit({
    postId: post.id,
    clientIp: "203.0.113.20",
    visitorToken: visitorA,
    nowMs: now,
    input: {
      authorName: "沈鹤",
      authorEmail: "shenhe@example.com",
      authorUrl: "https://shenhe.example.com",
      contentMd: "第一封来信 **加粗** <script>bad()</script>",
      renderToken: validToken,
      turnstileToken: "good-turnstile",
    },
  });
  expect(first.pending).toBe(true);
  expect(first.comment.contentHtml).toContain("<strong>加粗</strong>");
  expect(first.comment.contentHtml).not.toContain("<script>");
  expect("authorEmail" in first.comment).toBe(false);
  expect("ipHash" in first.comment).toBe(false);
  expect(await app.comments.listPublic(post.id)).toHaveLength(0);
  expect((await app.comments.listMinePending(post.id, visitorA)).map((c) => c.id)).toEqual([
    first.comment.id,
  ]);
  expect(await app.comments.listMinePending(post.id, visitorB)).toHaveLength(0);

  await app.engagement.setLike(post.id, visitorA, true);
  const upgraded = app.engagement.visitor(visitorA);
  expect(upgraded.token).toBe(visitorA);
  const returning = app.engagement.visitor(upgraded.cookie);
  expect(returning).toEqual({ token: visitorA });
  expect(await app.engagement.hasLiked(post.id, returning.token)).toBe(true);
  expect(await app.comments.listMinePending(post.id, returning.token)).toEqual([first.comment]);

  const inbox = await app.comments.listAdmin({ status: "pending" });
  expect(inbox.counts).toEqual({ pending: 1, approved: 0, spam: 0 });
  expect(inbox.comments[0]).toMatchObject({
    emailMask: "s***@e***.com",
    websiteMask: "s***.example.com",
  });

  // Moderation & author reply auto-approving parent + flattening nested replies
  await expect(
    app.comments.replyAsAuthor("missing", admin, { contentMd: "Hi" }),
  ).rejects.toMatchObject({ status: 404 });
  await app.comments.moderate(first.comment.id, { action: "spam" });
  await expect(
    app.comments.replyAsAuthor(first.comment.id, admin, { contentMd: "Hi" }),
  ).rejects.toMatchObject({ status: 409 });
  await app.comments.moderate(first.comment.id, { action: "restore" });

  const { reply, parentApproved } = await app.comments.replyAsAuthor(first.comment.id, admin, {
    contentMd: "谢谢来信！",
  });
  expect(parentApproved).toBe(true);
  expect(reply).toMatchObject({ isAuthor: true, rootId: first.comment.id });
  expect(await app.comments.listPublic(post.id)).toHaveLength(2);

  // Trusted visitor auto-approved; spoofing email from a different visitor is still held
  const second = await app.comments.submit({
    postId: post.id,
    clientIp: "203.0.113.21",
    visitorToken: visitorA,
    nowMs: now,
    input: {
      authorName: "沈鹤",
      contentMd: "第二次留言应该直接公开",
      replyToId: reply.id,
      renderToken: validToken,
      turnstileToken: "good-turnstile",
    },
  });
  expect(second.pending).toBe(false);
  expect(second.comment).toMatchObject({ rootId: first.comment.id, replyToId: reply.id });

  const spoof = await app.comments.submit({
    postId: post.id,
    clientIp: "203.0.113.22",
    visitorToken: visitorB,
    nowMs: now,
    input: {
      authorName: "冒充者",
      authorEmail: "shenhe@example.com",
      contentMd: "冒充邮箱测试",
      renderToken: validToken,
      turnstileToken: "good-turnstile",
    },
  });
  expect(spoof.pending).toBe(true);

  // Blocked words & maxLinks (counting authorUrl) downgrade to pending even when moderation = "none"
  await app.settings.update({
    comments: { moderation: "none", blockedWords: ["推广"], maxLinks: 1 },
  });
  expect(
    (
      await app.comments.submit({
        postId: post.id,
        clientIp: "203.0.113.23",
        visitorToken: visitorA,
        nowMs: now,
        input: {
          authorName: "访客",
          contentMd: "欢迎联系广告推广合作",
          renderToken: validToken,
          turnstileToken: "good-turnstile",
        },
      })
    ).pending,
  ).toBe(true);
  expect(
    (
      await app.comments.submit({
        postId: post.id,
        clientIp: "203.0.113.24",
        visitorToken: visitorA,
        nowMs: now,
        input: {
          authorName: "访客",
          authorUrl: "https://my-site.example",
          contentMd: "看 [this](https://a.test)",
          renderToken: validToken,
          turnstileToken: "good-turnstile",
        },
      })
    ).pending,
  ).toBe(true);

  // Sliding-window rate limit (no fixed-window boundary burst)
  const t0 = now + 10_000;
  const slidingIp = "203.0.113.99";
  const submitAt = (atMs: number, i: number) =>
    app.comments.submit({
      postId: post.id,
      clientIp: slidingIp,
      visitorToken: visitorA,
      nowMs: atMs,
      input: {
        authorName: "Slider",
        contentMd: `Msg ${i}`,
        renderToken: app.comments.issueFormToken(post.id, atMs - 5000),
        turnstileToken: "good-turnstile",
      },
    });
  await submitAt(t0, 1);
  for (let i = 2; i <= 5; i++) await submitAt(t0 + 599_000, i);
  await submitAt(t0 + 601_000, 6);
  await expect(submitAt(t0 + 601_000, 7)).rejects.toSatisfy(
    (err: unknown) => err instanceof CommentError && err.status === 429 && err.retryAfter === 598,
  );

  // Atomic comment idempotency replays retry, rejects edited payload, and stays reserved after delete
  const idemToken = app.comments.issueFormToken(post.id, t0 - 5000);
  const idemBase = {
    postId: post.id,
    clientIp: "203.0.113.77",
    visitorToken: "visitor-idem-token-12345678901",
    nowMs: t0,
    input: {
      authorName: "Retry Reader",
      contentMd: "Only once please!",
      renderToken: idemToken,
      turnstileToken: "good-turnstile",
      clientSubmissionId: "sub-001122334455",
    },
  };
  const firstIdem = await app.comments.submit(idemBase);
  const retryIdem = await app.comments.submit({ ...idemBase, nowMs: t0 + 1000 });
  expect(retryIdem.comment.id).toBe(firstIdem.comment.id);
  await expect(
    app.comments.submit({
      ...idemBase,
      nowMs: t0 + 2000,
      input: { ...idemBase.input, contentMd: "Edited text!" },
    }),
  ).rejects.toMatchObject({ code: "comment_idempotency_mismatch", status: 409 });
  await app.comments.moderate(firstIdem.comment.id, { action: "delete" });
  await expect(app.comments.submit({ ...idemBase, nowMs: t0 + 3000 })).rejects.toMatchObject({
    code: "comment_already_processed",
    status: 409,
  });

  // Policy and post visibility are re-checked inside the transaction after Turnstile resolves
  onTurnstile = async () => {
    await app.settings.update({ comments: { moderation: "all" } });
  };
  expect(
    (
      await app.comments.submit({
        postId: post.id,
        clientIp: "203.0.113.88",
        visitorToken: visitorA,
        nowMs: now,
        input: {
          authorName: "Reader",
          contentMd: "Mid-flight policy change",
          renderToken: validToken,
          turnstileToken: "good-turnstile",
        },
      })
    ).pending,
  ).toBe(true);

  onTurnstile = async () => {
    await app.posts.withdraw(post.id);
  };
  await expect(
    app.comments.submit({
      postId: post.id,
      clientIp: "203.0.113.89",
      visitorToken: visitorA,
      nowMs: now,
      input: {
        authorName: "Reader",
        contentMd: "Withdrawn mid-flight",
        renderToken: validToken,
        turnstileToken: "good-turnstile",
      },
    }),
  ).rejects.toMatchObject({ code: "post_not_found", status: 404 });
});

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

it("respects locked settings, tolerant reads, partial comment patches, deep-merged head, and public omission", async () => {
  const longTitle = "很长的锁定站点标题".repeat(10);
  const longDescription = "很长的历史站点简介。".repeat(45);
  const app = await start({
    ...headless,
    PENRIA_AUTH_SECRET: "super-secret-value-that-must-never-export",
    PENRIA_SITE_TITLE: longTitle,
    PENRIA_SITE_DESCRIPTION: longDescription,
    PENRIA_SITE_LOCKED: "true",
  });

  // Legacy oversized locked fields read cleanly; corrupt fields fall back per-field
  expect((await app.settings.get()).title).toBe(longTitle);
  expect((await app.settings.get()).description).toBe(longDescription);
  await app.repositories.settings.setMany({ defaultLocale: "invalid-locale", author: "Editor" });
  expect((await app.settings.get()).defaultLocale).toBe("zh-CN");
  expect((await app.settings.get()).author).toBe("Editor");

  // Locked fields remain read-only while operational settings & partial comment patches merge cleanly
  const updated = await app.settings.update({
    title: "尝试覆盖标题",
    captionMode: "random",
    captionLines: "第一句\n第二句",
    comments: {
      moderation: "all",
      blockedWords: ["secret-word"],
      blockedIpHashes: ["hash-alpha"],
      maxLinks: 1,
    },
  });
  expect(updated.title).toBe(longTitle);
  expect(updated.captionMode).toBe("random");

  const afterPartial = await app.settings.update({ comments: { requireEmail: true } });
  expect(afterPartial.comments).toEqual({
    moderation: "all",
    requireEmail: true,
    gravatarEnabled: false,
    blockedWords: ["secret-word"],
    blockedIpHashes: ["hash-alpha"],
    maxLinks: 1,
  });

  const publicSettings = await app.settings.getPublic();
  expect(publicSettings.captionLines).toBe("第一句\n第二句");
  expect("blockedWords" in publicSettings.comments).toBe(false);

  // Partial head updates deep-merge sibling fields and clear explicit "" / null when unlocked
  const unlocked = await start({ ...headless, PENRIA_SITE_DESCRIPTION: longDescription });
  await unlocked.settings.update({
    head: {
      favicon: "/favicon.ico",
      meta: { description: "Meta desc", keywords: "penria,blog" },
      verification: { google: "g-token", bing: "b-token" },
    },
  });
  const mergedHead = (
    await unlocked.settings.update({
      head: {
        meta: { author: "Penria Author", keywords: "" },
        verification: { bing: null, baidu: "bd-token" },
      },
    })
  ).head;
  expect(mergedHead).toEqual({
    favicon: "/favicon.ico",
    meta: { description: "Meta desc", author: "Penria Author" },
    verification: { google: "g-token", baidu: "bd-token" },
  });
});

it("rotates session cookies on password change and rate-limits repeated attempts", async () => {
  const baseUrl = "https://blog.example.com";
  const app = await start({ ...headless, PENRIA_BASE_URL: baseUrl });
  const admin = (await app.repositories.admins.findPrimaryAdmin())!;

  const cookieHeader = (headers: Headers) =>
    headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");

  const sessionA = await app.auth.api.signInEmail({ body: credentials, returnHeaders: true });
  const sessionB = await app.auth.api.signInEmail({ body: credentials, returnHeaders: true });
  const cookieA = cookieHeader(sessionA.headers);
  const headersA = new Headers({ cookie: cookieA });
  const headersB = new Headers({ cookie: cookieHeader(sessionB.headers) });

  // Rate limit on rapid wrong password attempts
  const statuses: number[] = [];
  let retryAfter: string | null = null;
  for (let i = 0; i < 4; i++) {
    const res = await app.auth.handler(
      new Request(`${baseUrl}/api/auth/change-password`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: cookieA,
          origin: baseUrl,
          [CLIENT_IP_HEADER]: "198.51.100.200",
        },
        body: JSON.stringify({
          currentPassword: "wrong-password-123",
          newPassword: "another-password-456",
          revokeOtherSessions: false,
        }),
      }),
    );
    statuses.push(res.status);
    if (res.status === 429) {
      retryAfter = res.headers.get("retry-after") ?? res.headers.get("x-retry-after");
    }
  }
  expect(statuses).toEqual([400, 400, 400, 429]);
  expect(Number(retryAfter)).toBeGreaterThan(0);

  // Valid password rotation forwards replacement Set-Cookie and revokes other sessions
  const rotated = await app.auth.api.changePassword({
    headers: headersA,
    returnHeaders: true,
    body: {
      currentPassword: credentials.password,
      newPassword: "a brand new stronger passphrase",
      revokeOtherSessions: true,
    },
  });
  expect(rotated.headers.getSetCookie().length).toBeGreaterThan(0);
  expect(
    (
      await app.auth.api.getSession({
        headers: new Headers({ cookie: cookieHeader(rotated.headers) }),
      })
    )?.user.id,
  ).toBe(admin.id);
  expect(await app.auth.api.getSession({ headers: headersB })).toBeNull();
});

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
    rendererVersion: "v2",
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

it("streams the original open file after unlink and replacement", async () => {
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
    });
    expect(charge).not.toHaveBeenCalled();
  } finally {
    gate.resolve();
    await Promise.allSettled(occupied);
  }
});

it("matches pre-normalization mapped and bracketed IP hashes in comment blocklists", async () => {
  const app = await start(headless);
  const admin = (await app.repositories.admins.findPrimaryAdmin())!;
  const { post } = await app.posts.createWithIdempotency(admin.id, {
    ...publishedInput,
    title: "Blocklist compat",
    slug: "blocklist-compat",
  });

  const legacyMappedHash = app.comments.hashIp("::ffff:203.0.113.9");
  const legacyBracketHash = app.comments.hashIp("[2001:db8::1]");
  await app.settings.update({
    comments: { blockedIpHashes: [legacyMappedHash, legacyBracketHash] },
  });

  const nowMs = Date.now();
  const renderToken = app.comments.issueFormToken(post.id, nowMs - 5_000);
  await expect(
    app.comments.submit({
      postId: post.id,
      clientIp: "203.0.113.9",
      visitorToken: "visitor-legacy-block-1",
      nowMs,
      input: { authorName: "Reader", contentMd: "Hello", renderToken },
    }),
  ).rejects.toMatchObject({ code: "ip_blocked" });

  await expect(
    app.comments.submit({
      postId: post.id,
      clientIp: "2001:db8::1",
      visitorToken: "visitor-legacy-block-2",
      nowMs,
      input: { authorName: "Reader", contentMd: "Hello", renderToken },
    }),
  ).rejects.toMatchObject({ code: "ip_blocked" });
});
