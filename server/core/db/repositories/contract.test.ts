import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SiteSettings, TiptapDoc } from "../../../../shared/schema";
import { siteSettingsSchema } from "../../../../shared/schema";
import {
  createPostgresRepositories,
  createSqliteRepositories,
  defaultMigrationsFolder,
  defaultPostgresMigrationsFolder,
  openPostgres,
  openSqlite,
  type Repositories,
} from "../../index";

const sampleDoc: TiptapDoc = {
  type: "doc",
  attrs: { v: 3 },
  content: [{ type: "paragraph", content: [{ type: "text", text: "Contract body text" }] }],
};

const resolveSettings = (stored: Record<string, unknown>): SiteSettings =>
  siteSettingsSchema.parse(stored);

function makeReplyInput(admin: { id: string; name: string; email: string }) {
  return {
    userId: admin.id,
    isAuthor: true,
    authorName: admin.name,
    authorEmail: admin.email,
    authorEmailHash: null,
    authorUrl: null,
    visitorTokenHash: null,
    ipHash: null,
    contentMd: "Welcome!",
    contentHtml: "<p>Welcome!</p>",
    status: "approved",
  } as const;
}

interface Harness {
  repos: Repositories;
  cleanup(): Promise<void>;
}

function registerRepositoryContractSuite(name: string, setup: () => Promise<Harness>) {
  describe(`Repository contract (${name})`, () => {
    let harness: Harness;

    beforeAll(async () => {
      harness = await setup();
    });

    afterAll(async () => {
      await harness?.cleanup();
    });

    async function ensureAdmin() {
      const { repos } = harness;
      const existing = await repos.admins.findPrimaryAdmin();
      if (existing) return existing;
      await repos.admins.claim({ name: "Editor A", email: "a@example.com" }, "hash-a", {
        title: "Contract Blog",
        slugStrategy: "sequence",
      });
      return (await repos.admins.findPrimaryAdmin())!;
    }

    it("enforces admin claim atomicity, settings filtering, and two-factor reset", async () => {
      const { repos } = harness;

      expect(await repos.admins.setupRequired()).toBe(true);
      const claims = await Promise.allSettled([
        repos.admins.claim({ name: "Editor A", email: "a@example.com" }, "hash-a", {
          title: "Winner A",
          slugStrategy: "sequence",
        }),
        repos.admins.claim({ name: "Editor B", email: "b@example.com" }, "hash-b", {
          title: "Winner B",
          slugStrategy: "sequence",
        }),
      ]);
      expect(claims.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(claims.filter((r) => r.status === "rejected")).toHaveLength(1);
      expect(await repos.admins.setupRequired()).toBe(false);
      const admin = (await repos.admins.findPrimaryAdmin())!;
      expect(admin.role).toBe("admin");
      expect(await repos.settings.get("title")).toBe(
        admin.email === "a@example.com" ? "Winner A" : "Winner B",
      );

      await repos.settings.setMany({
        title: "Contract Blog",
        __internal_flag: 99,
        author: "Writer",
      });
      const allSettings = await repos.settings.getAll();
      expect(allSettings.title).toBe("Contract Blog");
      expect(allSettings.author).toBe("Writer");
      expect("__internal_flag" in allSettings).toBe(false);

      await Promise.all([
        repos.settings.update((cur) => ({
          motif: { ...((cur.motif as Record<string, unknown>) ?? {}), mode: "manual" },
        })),
        repos.settings.update((cur) => ({
          motif: { ...((cur.motif as Record<string, unknown>) ?? {}), density: "subtle" },
        })),
      ]);
      expect(await repos.settings.get("motif")).toEqual({ mode: "manual", density: "subtle" });

      expect(await repos.admins.resetAllTwoFactor()).toBe(0);
    });

    it("enforces taxonomy hierarchy depth, cycle guards, tag uniqueness, and subtree post counts", async () => {
      const { repos } = harness;
      const admin = await ensureAdmin();

      const cat = await repos.taxonomy.createCategory({ name: "Tech", slug: "tech" });
      const childCat = await repos.taxonomy.createCategory({
        name: "Databases",
        slug: "databases",
        parentId: cat.id,
      });
      const grandChildCat = await repos.taxonomy.createCategory({
        name: "Postgres Internals",
        slug: "pg-internals",
        parentId: childCat.id,
      });
      await expect(
        repos.taxonomy.createCategory({ name: "Too Deep", parentId: grandChildCat.id }),
      ).rejects.toMatchObject({ code: "category_max_depth", status: 400 });
      await expect(
        repos.taxonomy.updateCategory(cat.id, { parentId: cat.id }),
      ).rejects.toMatchObject({ code: "category_cycle", status: 400 });
      await expect(
        repos.taxonomy.updateCategory(cat.id, { parentId: grandChildCat.id }),
      ).rejects.toMatchObject({ code: "category_cycle", status: 400 });
      const renamedChild = await repos.taxonomy.updateCategory(childCat.id, {
        name: "Storage",
        slug: "storage",
        description: "DB storage engines",
      });
      expect(renamedChild).toMatchObject({
        name: "Storage",
        slug: "storage",
        parentId: cat.id,
        description: "DB storage engines",
      });
      const tags = await repos.taxonomy.ensureTags(["Postgres", "SQLite", "Postgres"]);
      expect(tags).toHaveLength(2);
      const renamedTag = await repos.taxonomy.updateTag(tags[0]!.id, {
        name: "PostgreSQL",
        slug: "postgresql",
      });
      expect(renamedTag).toMatchObject({ name: "PostgreSQL", slug: "postgresql" });
      await expect(
        repos.taxonomy.updateTag(tags[1]!.id, { slug: "postgresql" }),
      ).rejects.toMatchObject({ code: "tag_exists", status: 409 });

      const subPost = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "Grandchild Post",
        contentJson: sampleDoc,
        input: {
          title: "Grandchild Post",
          slug: "grandchild-post",
          excerpt: "",
          categoryId: grandChildCat.id,
          status: "published",
          pinned: false,
          allowComments: true,
        },
        rendered: {
          html: "<p>Sub</p>",
          text: "Sub",
          toc: [],
          rendererVersion: "v1",
          wordCount: 1,
          readingTimeMinutes: 1,
        },
      });
      if (subPost.kind !== "created") throw new Error("Expected created");
      const treeCounts = await repos.taxonomy.listCategoriesWithCounts({ publishedOnly: true });
      const rootCounted = treeCounts.find((c) => c.id === cat.id)!;
      const grandCounted = treeCounts.find((c) => c.id === grandChildCat.id)!;
      expect(rootCounted.depth).toBe(1);
      expect(rootCounted.directPostCount).toBe(0);
      expect(rootCounted.totalPostCount).toBe(1);
      expect(grandCounted.depth).toBe(3);
      expect(grandCounted.directPostCount).toBe(1);
      expect(
        (
          await repos.posts.listPublishedSummariesByCategoryIds([
            cat.id,
            childCat.id,
            grandChildCat.id,
          ])
        ).map((p) => p.id),
      ).toContain(subPost.post.id);

      await repos.posts.deleteAtomic(subPost.post.id);
      await repos.taxonomy.deleteCategory(grandChildCat.id);
      await repos.taxonomy.deleteCategory(childCat.id);
      await repos.taxonomy.deleteCategory(cat.id);
      for (const tag of tags) await repos.taxonomy.deleteTag(tag.id);
    });

    it("limits feeds to the newest indexable posts regardless of pinning", async () => {
      const { posts } = harness.repos;
      const authorId = (await ensureAdmin()).id;
      const now = new Date("2025-01-03");
      const recent = new Date("2025-01-02");
      const entries = [
        { slug: "pinned", pinned: true, publishedAt: new Date("2025-01-01") },
        { slug: "recent-a", publishedAt: recent },
        { slug: "recent-b", publishedAt: null, createdAt: recent },
        { slug: "protected", passwordHash: "hash" },
        { slug: "private", visibility: "private" },
        { slug: "unlisted", visibility: "unlisted" },
        { slug: "future", publishedAt: new Date("2025-01-04") },
      ] as const;
      for (const entry of entries) {
        await posts.create({
          authorId,
          id: entry.slug,
          title: entry.slug,
          status: "published",
          contentJson: sampleDoc,
          publishedAt: now,
          ...entry,
        });
      }
      const feed = await posts.listFeedPosts(20, now);
      expect(feed.map((post) => post.id)).toEqual(["recent-b", "recent-a", "pinned"]);
      expect(Object.keys(feed[0]!).sort()).toEqual([
        "categoryId",
        "contentHtml",
        "createdAt",
        "excerpt",
        "id",
        "publishedAt",
        "slug",
        "title",
        "updatedAt",
      ]);
      expect(await posts.listFeedPosts(1, now)).toEqual(feed.slice(0, 1));
      for (const entry of entries) await posts.deleteAtomic(entry.slug);
    });

    it("manages post lifecycle, sequence slugs, idempotency, engagement, media visibility, and withdrawal", async () => {
      const { repos } = harness;
      const admin = await ensureAdmin();
      await repos.settings.setMany({ slugStrategy: "sequence" });

      const cat = await repos.taxonomy.createCategory({ name: "Lifecycle", slug: "lifecycle" });
      const tag = await repos.taxonomy.createTag({ name: "Contract", slug: "contract" });

      const mediaA = await repos.media.claimPending({
        sha256: "a".repeat(64),
        storageDriver: "local",
        storageKey: "2026/a.webp",
        originalName: "a.png",
        mimeType: "image/webp",
        sizeBytes: 128,
        width: 10,
        height: 10,
        uploadedBy: admin.id,
      });
      const mediaDup = await repos.media.claimPending({
        sha256: "a".repeat(64),
        storageDriver: "local",
        storageKey: "2026/a2.webp",
        originalName: "a2.png",
        mimeType: "image/webp",
        sizeBytes: 128,
        width: 10,
        height: 10,
        uploadedBy: admin.id,
      });
      expect(mediaDup.id).toBe(mediaA.id);
      await repos.media.markReady(mediaA.id);
      expect((await repos.media.findByIds([mediaA.id])).get(mediaA.id)?.status).toBe("ready");

      const created1 = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "First Sequenced",
        contentJson: sampleDoc,
        input: {
          title: "First Sequenced",
          excerpt: "Excerpt 1",
          categoryId: cat.id,
          coverMediaId: mediaA.id,
          tagIds: [tag.id],
          status: "published",
          pinned: false,
          allowComments: true,
        },
        rendered: {
          html: "<p>First</p>",
          text: "First",
          toc: [],
          rendererVersion: "v1",
          wordCount: 1,
          readingTimeMinutes: 1,
        },
        idempotency: { scopeKey: "contract:create:1", requestHash: "hash-1" },
      });
      expect(created1.kind).toBe("created");
      if (created1.kind !== "created") throw new Error("Expected created");
      expect(created1.post.slug).toBe("1");
      expect((await repos.media.findById(mediaA.id))?.visibility).toBe("public");

      const replayed = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "First Sequenced",
        contentJson: sampleDoc,
        input: {
          title: "First Sequenced",
          excerpt: "Excerpt 1",
          status: "draft",
          pinned: false,
          allowComments: true,
        },
        idempotency: { scopeKey: "contract:create:1", requestHash: "hash-1" },
      });
      expect(replayed).toMatchObject({ kind: "replayed", post: { id: created1.post.id } });

      const mismatched = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "Different",
        contentJson: sampleDoc,
        input: {
          title: "Different",
          excerpt: "",
          status: "draft",
          pinned: false,
          allowComments: true,
        },
        idempotency: { scopeKey: "contract:create:1", requestHash: "hash-different" },
      });
      expect(mismatched).toMatchObject({
        kind: "idempotency_mismatch",
        post: { id: created1.post.id },
      });

      await expect(repos.media.markDeletingIfUnusedAtomic(mediaA.id)).rejects.toMatchObject({
        code: "media_in_use",
        status: 409,
      });

      const createdFive = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "Manual Five",
        contentJson: sampleDoc,
        input: {
          title: "Manual Five",
          slug: "5",
          excerpt: "",
          status: "published",
          pinned: false,
          allowComments: true,
        },
        rendered: {
          html: "<p>Five</p>",
          text: "Five",
          toc: [],
          rendererVersion: "v1",
          wordCount: 1,
          readingTimeMinutes: 1,
        },
      });
      expect(createdFive.kind).toBe("created");

      const createdSix = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "Draft Six",
        contentJson: sampleDoc,
        input: {
          title: "Draft Six",
          excerpt: "",
          status: "draft",
          pinned: false,
          allowComments: true,
        },
      });
      expect(createdSix.kind).toBe("created");
      if (createdSix.kind !== "created" || createdFive.kind !== "created") {
        throw new Error("Expected created");
      }
      expect(createdSix.post.slug).toBe("6");

      const hydrated = await repos.posts.findPublishedSummariesByIds([
        createdSix.post.id,
        createdFive.post.id,
        created1.post.id,
      ]);
      expect(hydrated.map((p) => p.id)).toEqual([createdFive.post.id, created1.post.id]);

      const pubCats = await repos.taxonomy.listCategoriesWithCounts({ publishedOnly: true });
      expect(pubCats.find((c) => c.id === cat.id)?.postCount).toBe(1);

      await Promise.all([
        repos.posts.setLike(created1.post.id, "v1", true),
        repos.posts.setLike(created1.post.id, "v2", true),
        repos.posts.setLike(created1.post.id, "v3", true),
      ]);
      expect((await repos.posts.findById(created1.post.id))?.likeCount).toBe(3);
      expect(await repos.posts.setLike(created1.post.id, "v2", false)).toEqual({
        liked: false,
        likeCount: 2,
      });
      expect(await repos.posts.hasLiked(created1.post.id, "v1")).toBe(true);
      await repos.posts.incrementViewsBatch(new Map([[created1.post.id, 3]]));
      expect((await repos.posts.findById(created1.post.id))?.viewCount).toBe(3);

      const futureScheduled = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "Future Scheduled",
        contentJson: sampleDoc,
        input: {
          title: "Future Scheduled",
          slug: "future-contract",
          excerpt: "",
          status: "published",
          publishedAt: new Date(Date.now() + 3_600_000).toISOString(),
          pinned: false,
          allowComments: true,
        },
        rendered: {
          html: "<p>Future</p>",
          text: "Future",
          toc: [],
          rendererVersion: "v1",
          wordCount: 1,
          readingTimeMinutes: 1,
        },
      });
      if (futureScheduled.kind !== "created") throw new Error("Expected created");
      expect((await repos.posts.listSearchDocuments()).map((d) => d.id)).not.toContain(
        futureScheduled.post.id,
      );

      const { id, version, draftVersion } = created1.post;
      for (const stale of [
        { expectedVersion: version + 1 },
        { expectedDraftVersion: draftVersion + 1 },
      ]) {
        await expect(repos.posts.withdrawAtomic(id, stale)).rejects.toMatchObject({
          code: "conflict",
          status: 409,
        });
      }
      expect((await repos.posts.findById(id))?.status).toBe("published");
      const withdrawn = await repos.posts.withdrawAtomic(id, {
        expectedVersion: version,
        expectedDraftVersion: draftVersion,
      });
      expect(withdrawn.post.status).toBe("draft");
      expect((await repos.media.findById(mediaA.id))?.visibility).toBe("private");

      await repos.posts.deleteAtomic(created1.post.id);
      const deleting = await repos.media.markDeletingIfUnusedAtomic(mediaA.id);
      expect(deleting?.id).toBe(mediaA.id);
      expect(await repos.media.deleteById(mediaA.id)).toBe(true);

      await repos.posts.deleteAtomic(createdFive.post.id);
      await repos.posts.deleteAtomic(createdSix.post.id);
      await repos.posts.deleteAtomic(futureScheduled.post.id);
      await repos.taxonomy.deleteTag(tag.id);
      await repos.taxonomy.deleteCategory(cat.id);
    });

    it("handles concurrent publish vs autosave race and stale draft version conflicts", async () => {
      const { repos } = harness;
      const admin = await ensureAdmin();

      const scheduledIso = new Date(Date.now() + 7_200_000).toISOString();
      const raceDraft = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "Race Draft",
        contentJson: sampleDoc,
        input: {
          title: "Race Draft",
          slug: "race-draft",
          excerpt: "",
          status: "draft",
          pinned: false,
          allowComments: true,
        },
      });
      if (raceDraft.kind !== "created") throw new Error("Expected created");

      await Promise.allSettled([
        repos.posts.publishAtomic({
          id: raceDraft.post.id,
          expectedVersion: raceDraft.post.version,
          expectedDraftVersion: raceDraft.post.draftVersion,
          candidateTitle: "Race Draft",
          candidateRawSlug: "race-draft",
          candidateExcerptRaw: "",
          candidateCoverId: null,
          candidateCategoryId: null,
          candidateAllowComments: true,
          candidatePinned: false,
          candidatePublishedAt: scheduledIso,
          candidateDoc: sampleDoc,
          rendered: {
            html: "<p>Race</p>",
            text: "Race",
            toc: [],
            rendererVersion: "v1",
            wordCount: 1,
            readingTimeMinutes: 1,
          },
        }),
        repos.posts.saveDraftAtomic({
          id: raceDraft.post.id,
          input: { title: "Autosave Title", publishedAt: null },
        }),
      ]);
      const racedPost = (await repos.posts.findById(raceDraft.post.id))!;
      if (racedPost.status === "published") {
        expect(racedPost.publishedAt?.toISOString()).toBe(scheduledIso);
        expect(racedPost.draftSnapshotJson?.publishedAt).toBeNull();
      } else {
        expect(racedPost.status).toBe("draft");
      }
      await expect(
        repos.posts.saveDraftAtomic({
          id: raceDraft.post.id,
          input: { title: "Stale", expectedDraftVersion: 0 },
        }),
      ).rejects.toMatchObject({ code: "draft_conflict", status: 409 });

      await repos.posts.deleteAtomic(raceDraft.post.id);
    });

    it("enforces post comments moderation, author reply auto-approval, and approved counts", async () => {
      const { repos } = harness;
      const admin = await ensureAdmin();

      const postRes = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "Comment Post",
        contentJson: sampleDoc,
        input: {
          title: "Comment Post",
          slug: "contract-comments-post",
          excerpt: "",
          status: "published",
          pinned: false,
          allowComments: true,
        },
        rendered: {
          html: "<p>Comments</p>",
          text: "Comments",
          toc: [],
          rendererVersion: "v1",
          wordCount: 1,
          readingTimeMinutes: 1,
        },
      });
      if (postRes.kind !== "created") throw new Error("Expected created");

      const comment1 = await repos.comments.createAtomic({
        target: { kind: "post", id: postRes.post.id },
        data: { authorName: "Reader", contentMd: "Hello!" },
        visitorTokenHash: "visitor-hash-1",
        ipHash: "ip-hash-1",
        authorEmail: null,
        authorEmailHash: null,
        renderedHtml: "<p>Hello!</p>",
        linkCount: 0,
        resolveSettings,
        now: new Date(),
      });
      expect(comment1.comment.status).toBe("pending");

      const replyInput = makeReplyInput(admin);
      await repos.comments.updateStatus(comment1.comment.id, "spam");
      await expect(
        repos.comments.replyAsAuthor(comment1.comment.id, replyInput),
      ).rejects.toMatchObject({ status: 409 });
      await repos.comments.updateStatus(comment1.comment.id, "pending");
      const replied = await repos.comments.replyAsAuthor(comment1.comment.id, replyInput);
      expect(replied?.parentApproved).toBe(true);
      expect(replied?.reply.rootId).toBe(comment1.comment.id);
      expect(
        (await repos.comments.countApprovedForPosts([postRes.post.id])).get(postRes.post.id),
      ).toBe(2);

      await repos.posts.deleteAtomic(postRes.post.id);
    });

    it("manages standalone pages, nav listing, page-scoped comments, and cascade delete", async () => {
      const { repos } = harness;
      const admin = await ensureAdmin();
      const replyInput = makeReplyInput(admin);

      const postRes = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "Cross-Target Guard Post",
        contentJson: sampleDoc,
        input: {
          title: "Cross-Target Guard Post",
          slug: "cross-target-guard",
          excerpt: "",
          status: "published",
          pinned: false,
          allowComments: true,
        },
        rendered: {
          html: "<p>Cross</p>",
          text: "Cross",
          toc: [],
          rendererVersion: "v1",
          wordCount: 1,
          readingTimeMinutes: 1,
        },
      });
      if (postRes.kind !== "created") throw new Error("Expected created");
      const postComment = await repos.comments.createAtomic({
        target: { kind: "post", id: postRes.post.id },
        data: { authorName: "Reader", contentMd: "Hello!" },
        visitorTokenHash: "visitor-cross",
        ipHash: null,
        authorEmail: null,
        authorEmailHash: null,
        renderedHtml: "<p>Hello!</p>",
        linkCount: 0,
        resolveSettings,
        now: new Date(),
      });
      const postReply = await repos.comments.replyAsAuthor(postComment.comment.id, replyInput);

      const page = await repos.pages.create({
        authorId: admin.id,
        title: "Guestbook",
        slug: "message",
        contentJson: sampleDoc,
        contentHtml: "<p>Test</p>",
        tocJson: [],
        rendererVersion: "v3",
        status: "published",
        showInNav: true,
        navOrder: 1,
        allowComments: true,
        publishedAt: new Date(),
      });
      expect(await repos.pages.listNavPages()).toMatchObject([{ id: page.id, slug: "message" }]);

      const target = { kind: "page" as const, id: page.id };
      const submission = {
        target,
        data: { authorName: "Guest", contentMd: "Hello!" },
        visitorTokenHash: "visitor-page",
        ipHash: null,
        authorEmail: null,
        authorEmailHash: null,
        renderedHtml: "<p>Hello!</p>",
        linkCount: 0,
        resolveSettings,
        now: new Date(),
      };
      await expect(
        repos.comments.createAtomic({
          ...submission,
          data: { ...submission.data, replyToId: postReply!.reply.id },
        }),
      ).rejects.toMatchObject({ code: "parent_not_found" });

      const { comment } = await repos.comments.createAtomic(submission);
      expect(comment).toMatchObject({ pageId: page.id, postId: null });
      expect(await repos.comments.listPendingByVisitor(target, "visitor-page")).toHaveLength(1);
      const response = await repos.comments.replyAsAuthor(comment.id, replyInput);
      expect(response?.reply).toMatchObject({ postId: null, pageId: page.id, rootId: comment.id });
      expect(await repos.comments.listApproved(target)).toHaveLength(2);

      await repos.pages.update(page.id, { allowComments: false }, page.version);
      await expect(repos.comments.createAtomic(submission)).rejects.toMatchObject({
        code: "comments_closed",
      });
      await repos.pages.update(page.id, { status: "draft" }, page.version + 1);
      await expect(repos.comments.createAtomic(submission)).rejects.toMatchObject({
        code: "post_not_found",
      });
      expect(await repos.pages.listNavPages()).toEqual([]);

      await repos.pages.delete(page.id);
      expect(await repos.comments.findById(comment.id)).toBeUndefined();
      expect(await repos.comments.findById(response!.reply.id)).toBeUndefined();
      await repos.posts.deleteAtomic(postRes.post.id);
    });

    it("manages moments visibility, optimistic concurrency, exact tag filter, and public tag listing", async () => {
      const { repos } = harness;
      const admin = await ensureAdmin();

      const moment = await repos.moments.create({
        authorId: admin.id,
        contentMd: "test",
        contentHtml: "test",
        tags: ["tag", "早安"],
        pinned: false,
        visibility: "private",
      });
      expect(await repos.moments.hasPublicMoments()).toBe(false);
      const changed = await repos.moments.update(moment.id, {
        expectedUpdatedAt: moment.updatedAt,
        visibility: "public",
      });
      expect(changed!.updatedAt.getTime()).toBeGreaterThan(moment.updatedAt.getTime());
      await expect(
        repos.moments.update(moment.id, { expectedUpdatedAt: moment.updatedAt, pinned: true }),
      ).rejects.toMatchObject({ code: "moment_conflict", status: 409 });
      expect(await repos.moments.getById(moment.id)).toMatchObject({
        pinned: false,
        visibility: "public",
      });
      expect(await repos.moments.list({ tag: "早安" })).toHaveLength(1);
      expect(await repos.moments.list({ tag: "早" })).toEqual([]);
      expect(await repos.moments.listDistinctPublicTags()).toContain("tag");
      await repos.moments.delete(moment.id);
    });

    it("projects and filters admin post summaries via listAdminSummaries", async () => {
      const { repos } = harness;
      const admin = await ensureAdmin();
      const summaryCat = await repos.taxonomy.createCategory({
        name: "SummaryCat",
        slug: "summary-cat",
      });
      const summaryTag = await repos.taxonomy.createTag({
        name: "SummaryTag",
        slug: "summary-tag",
      });

      const pubRes = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "Projected Alpha 100%",
        contentJson: sampleDoc,
        input: {
          title: "Projected Alpha 100%",
          slug: "projected-alpha",
          excerpt: "Alpha excerpt token",
          categoryId: summaryCat.id,
          tagIds: [summaryTag.id],
          status: "published",
          visibility: "public",
          pinned: false,
          allowComments: true,
        },
        rendered: {
          html: "<p>Heavy HTML</p>",
          text: "Heavy body text",
          toc: [{ id: "h1", text: "Heading", level: 2 }],
          rendererVersion: "v1",
          wordCount: 3,
          readingTimeMinutes: 1,
        },
      });
      const privRes = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "Projected Beta Draft",
        contentJson: sampleDoc,
        input: {
          title: "Projected Beta Draft",
          slug: "projected-beta",
          excerpt: "Beta excerpt",
          categoryId: summaryCat.id,
          status: "draft",
          visibility: "private",
          pinned: false,
          allowComments: true,
        },
      });
      const unlistedScheduledRes = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "Projected Gamma Future",
        contentJson: sampleDoc,
        input: {
          title: "Projected Gamma Future",
          slug: "projected-gamma",
          excerpt: "Gamma excerpt",
          categoryId: summaryCat.id,
          status: "published",
          visibility: "unlisted",
          publishedAt: new Date(Date.now() + 7_200_000).toISOString(),
          pinned: false,
          allowComments: true,
        },
        rendered: {
          html: "<p>Gamma</p>",
          text: "Gamma",
          toc: [],
          rendererVersion: "v1",
          wordCount: 1,
          readingTimeMinutes: 1,
        },
      });
      if (
        pubRes.kind !== "created" ||
        privRes.kind !== "created" ||
        unlistedScheduledRes.kind !== "created"
      ) {
        throw new Error("Expected created");
      }

      // Add a draft snapshot to the published post so lightweight draft projection and draft search are verified.
      await repos.posts.saveDraftAtomic({
        id: pubRes.post.id,
        input: {
          title: "Projected SnapshotRename",
          slug: "projected-snapshot-slug",
          excerpt: "Draft excerpt override",
          allowComments: false,
        },
      });

      const byCat = await repos.posts.listAdminSummaries({ categoryIds: [summaryCat.id] });
      expect(byCat.total).toBe(3);
      expect(byCat.rows).toHaveLength(3);
      for (const row of byCat.rows) {
        expect("contentJson" in row).toBe(false);
        expect("contentHtml" in row).toBe(false);
        expect("contentText" in row).toBe(false);
        expect("tocJson" in row).toBe(false);
        expect("draftSnapshotJson" in row).toBe(false);
        expect(row.id).toBeTruthy();
        expect(row.title).toBeTruthy();
        expect(row.slug).toBeTruthy();
      }
      const pubRow = byCat.rows.find((r) => r.id === pubRes.post.id)!;
      expect(pubRow).toMatchObject({
        hasDraft: true,
        draftTitle: "Projected SnapshotRename",
        draftSlug: "projected-snapshot-slug",
        draftExcerpt: "Draft excerpt override",
        draftCategoryId: summaryCat.id,
        draftVisibility: "public",
        draftAllowComments: false,
      });
      const privRow = byCat.rows.find((r) => r.id === privRes.post.id)!;
      expect(privRow).toMatchObject({
        hasDraft: false,
        draftTitle: null,
        draftSlug: null,
        draftExcerpt: null,
        draftCategoryId: null,
        draftVisibility: null,
        draftAllowComments: null,
      });

      const statusCounts = await repos.posts.countAdminByStatus();
      expect(statusCounts.published).toBeGreaterThanOrEqual(1);
      expect(statusCounts.draft).toBeGreaterThanOrEqual(1);
      expect(statusCounts.scheduled).toBeGreaterThanOrEqual(1);
      expect(statusCounts.all).toBe(
        statusCounts.published +
          statusCounts.draft +
          statusCounts.scheduled +
          statusCounts.archived,
      );

      expect(await repos.posts.listAdminSummaries({ categoryIds: [] })).toEqual({
        rows: [],
        total: 0,
      });

      const publishedOnly = await repos.posts.listAdminSummaries({
        categoryIds: [summaryCat.id],
        status: "published",
      });
      expect(publishedOnly.total).toBe(1);
      expect(publishedOnly.rows.map((r) => r.id)).toEqual([pubRes.post.id]);

      const scheduledOnly = await repos.posts.listAdminSummaries({
        categoryIds: [summaryCat.id],
        status: "scheduled",
      });
      expect(scheduledOnly.total).toBe(1);
      expect(scheduledOnly.rows.map((r) => r.id)).toEqual([unlistedScheduledRes.post.id]);

      const privateOnly = await repos.posts.listAdminSummaries({
        categoryIds: [summaryCat.id],
        visibility: "private",
      });
      expect(privateOnly.total).toBe(1);
      expect(privateOnly.rows.map((r) => r.id)).toEqual([privRes.post.id]);

      const byTag = await repos.posts.listAdminSummaries({ tagId: summaryTag.id });
      expect(byTag.total).toBe(1);
      expect(byTag.rows.map((r) => r.id)).toEqual([pubRes.post.id]);

      // Search across title (with escaped LIKE literal '%'), draft snapshot title, tag name, and category name.
      const literalPercent = await repos.posts.listAdminSummaries({
        categoryIds: [summaryCat.id],
        search: "100%",
      });
      expect(literalPercent.total).toBe(1);
      expect(literalPercent.rows[0]?.id).toBe(pubRes.post.id);

      const snapshotSearch = await repos.posts.listAdminSummaries({
        search: "snapshotrename summarytag",
      });
      expect(snapshotSearch.total).toBe(1);
      expect(snapshotSearch.rows[0]?.id).toBe(pubRes.post.id);

      const categoryNameSearch = await repos.posts.listAdminSummaries({
        search: "summarycat beta",
      });
      expect(categoryNameSearch.total).toBe(1);
      expect(categoryNameSearch.rows[0]?.id).toBe(privRes.post.id);

      // Pagination: limit + offset and offset-only preserve total count.
      const paged = await repos.posts.listAdminSummaries({
        categoryIds: [summaryCat.id],
        limit: 1,
        offset: 1,
      });
      expect(paged.total).toBe(3);
      expect(paged.rows).toHaveLength(1);
      expect(paged.rows[0]?.id).toBe(byCat.rows[1]?.id);

      const offsetOnly = await repos.posts.listAdminSummaries({
        categoryIds: [summaryCat.id],
        offset: 2,
      });
      expect(offsetOnly.total).toBe(3);
      expect(offsetOnly.rows).toHaveLength(1);
      expect(offsetOnly.rows[0]?.id).toBe(byCat.rows[2]?.id);

      await repos.posts.deleteAtomic(pubRes.post.id);
      await repos.posts.deleteAtomic(privRes.post.id);
      await repos.posts.deleteAtomic(unlistedScheduledRes.post.id);
      expect(await repos.posts.listAdminSummaries({ categoryIds: [summaryCat.id] })).toEqual({
        rows: [],
        total: 0,
      });
      await repos.taxonomy.deleteTag(summaryTag.id);
      await repos.taxonomy.deleteCategory(summaryCat.id);
    });

    it("manages post revision history, auto throttling/pruning, restore reconciliation, and cleanup", async () => {
      const { repos } = harness;
      const admin = await ensureAdmin();
      const baseOrigin = "https://contract.example.com";

      const cat1 = await repos.taxonomy.createCategory({ name: "RevCat1", slug: "rev-cat-1" });
      const [tagA, tagB] = await repos.taxonomy.ensureTags(["RevTagA", "RevTagB"]);
      const coverMedia = await repos.media.claimPending({
        sha256: `rev-cover-${randomBytes(8).toString("hex")}`,
        storageDriver: "local",
        storageKey: "rev-cover.png",
        originalName: "rev-cover.png",
        mimeType: "image/png",
        sizeBytes: 128,
        uploadedBy: admin.id,
      });
      await repos.media.markReady(coverMedia.id);
      const inlineMedia = await repos.media.claimPending({
        sha256: `rev-inline-${randomBytes(8).toString("hex")}`,
        storageDriver: "local",
        storageKey: "rev-inline.png",
        originalName: "rev-inline.png",
        mimeType: "image/png",
        sizeBytes: 128,
        uploadedBy: admin.id,
      });
      await repos.media.markReady(inlineMedia.id);

      const docWithMedia: TiptapDoc = {
        type: "doc",
        attrs: { v: 3 },
        content: [
          { type: "paragraph", content: [{ type: "text", text: "V1 body" }] },
          {
            type: "image",
            attrs: { src: `/api/media/${inlineMedia.id}`, mediaId: inlineMedia.id, alt: "pic" },
          },
        ],
      };
      const t0 = new Date("2026-01-01T00:00:00.000Z");

      // 1. Publishing via createAtomic creates initial 'publish' revision; idempotent replay does not duplicate
      const idem = { scopeKey: `rev-create-${randomBytes(4).toString("hex")}`, requestHash: "h1" };
      const created = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "Rev Post V1",
        contentJson: docWithMedia,
        idempotency: idem,
        baseOrigin,
        now: t0,
        input: {
          title: "Rev Post V1",
          slug: "rev-post-v1",
          excerpt: "V1 excerpt",
          coverMediaId: coverMedia.id,
          categoryId: cat1.id,
          tagIds: [tagB!.id, tagA!.id],
          status: "published",
          visibility: "public",
          pinned: false,
          allowComments: true,
        },
        rendered: {
          html: "<p>V1 body</p>",
          text: "V1 body",
          toc: [],
          rendererVersion: "v1",
          wordCount: 2,
          readingTimeMinutes: 1,
        },
      });
      if (created.kind !== "created") throw new Error("Expected created");
      const post = created.post;

      const replayed = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "Rev Post V1",
        contentJson: docWithMedia,
        idempotency: idem,
        baseOrigin,
        now: new Date(t0.getTime() + 1000),
        input: {
          title: "Rev Post V1",
          slug: "rev-post-v1",
          excerpt: "V1 excerpt",
          coverMediaId: coverMedia.id,
          categoryId: cat1.id,
          tagIds: [tagB!.id, tagA!.id],
          status: "published",
          visibility: "public",
          pinned: false,
          allowComments: true,
        },
        rendered: {
          html: "<p>V1 body</p>",
          text: "V1 body",
          toc: [],
          rendererVersion: "v1",
          wordCount: 2,
          readingTimeMinutes: 1,
        },
      });
      expect(replayed.kind).toBe("replayed");

      const afterCreate = await repos.posts.listRevisions(post.id);
      expect(afterCreate.hasMore).toBe(false);
      expect(afterCreate.revisions).toHaveLength(1);
      expect(afterCreate.revisions[0]).toMatchObject({
        reason: "publish",
        label: null,
        title: "Rev Post V1",
      });
      expect("contentJson" in afterCreate.revisions[0]!).toBe(false);
      const firstPublishRevId = afterCreate.revisions[0]!.id;

      // 2. Pin-only save and sub-interval draft saves do not insert auto revisions
      const pinned = await repos.posts.saveDraftAtomic({
        id: post.id,
        input: {
          pinned: true,
          expectedVersion: post.version,
          expectedDraftVersion: post.draftVersion,
        },
        now: new Date(t0.getTime() + 600_000),
        baseOrigin,
      });
      expect((await repos.posts.listRevisions(post.id)).revisions).toHaveLength(1);

      const quickDraft = await repos.posts.saveDraftAtomic({
        id: post.id,
        input: {
          title: "Quick Draft",
          expectedVersion: pinned.version,
          expectedDraftVersion: pinned.draftVersion,
        },
        now: new Date(t0.getTime() + 60_000),
        baseOrigin,
      });
      expect((await repos.posts.listRevisions(post.id)).revisions).toHaveLength(1);

      // 3. Once the interval elapses, a save checkpoints the content it overwrites
      const autoSaved1 = await repos.posts.saveDraftAtomic({
        id: post.id,
        input: {
          title: "Auto Snapshot 1",
          slug: "staged-custom-slug",
          visibility: "unlisted",
          allowComments: false,
          pinned: false,
          publishedAt: "2026-06-01T00:00:00.000Z",
          coverMediaId: null,
          categoryId: null,
          tagIds: [],
          contentJson: sampleDoc,
          expectedVersion: quickDraft.version,
          expectedDraftVersion: quickDraft.draftVersion,
        },
        passwordHash: null,
        now: new Date(t0.getTime() + 301_000),
        baseOrigin,
      });
      const [auto1, publish1] = (await repos.posts.listRevisions(post.id)).revisions;
      expect([auto1!.reason, publish1!.reason]).toEqual(["auto", "publish"]);
      const auto1Detail = (await repos.posts.findRevisionById(post.id, auto1!.id))!;
      expect(auto1Detail.title).toBe("Quick Draft");
      expect(auto1Detail.contentJson).toEqual(docWithMedia);

      const settingsDraft = await repos.posts.saveDraftAtomic({
        id: post.id,
        input: {
          allowComments: true,
          expectedVersion: autoSaved1.version,
          expectedDraftVersion: autoSaved1.draftVersion,
        },
        now: new Date(t0.getTime() + 700_000),
        baseOrigin,
      });
      expect((await repos.posts.listRevisions(post.id)).revisions[0]).toMatchObject({
        reason: "auto",
        title: "Auto Snapshot 1",
      });

      // Overwriting content that already matches the latest revision adds nothing
      const unchangedDraft = await repos.posts.saveDraftAtomic({
        id: post.id,
        input: {
          allowComments: false,
          expectedVersion: settingsDraft.version,
          expectedDraftVersion: settingsDraft.draftVersion,
        },
        now: new Date(t0.getTime() + 1_000_000),
        baseOrigin,
      });
      expect((await repos.posts.listRevisions(post.id)).revisions).toHaveLength(3);

      // 4. Manual checkpoint captures current working draft snapshot
      const manualRev = await repos.posts.createRevisionAtomic({
        postId: post.id,
        label: "Before rewrite",
        now: new Date(t0.getTime() + 750_000),
      });
      expect(manualRev).toMatchObject({
        reason: "manual",
        label: "Before rewrite",
        title: "Auto Snapshot 1",
      });

      // 5. Re-publishing unchanged live 6 fields skips duplicate 'publish'; changed fields record 'publish'
      const pub2 = await repos.posts.publishAtomic({
        id: post.id,
        expectedVersion: unchangedDraft.version,
        expectedDraftVersion: unchangedDraft.draftVersion,
        candidateTitle: "Rev Post V2",
        candidateRawSlug: "rev-post-v1",
        candidateExcerptRaw: "",
        candidateCoverId: null,
        candidateCategoryId: null,
        candidateAllowComments: true,
        candidatePinned: false,
        candidatePublishedAt: t0.toISOString(),
        candidateDoc: sampleDoc,
        tagIds: [],
        rendered: {
          html: "<p>Contract body text</p>",
          text: "Contract body text",
          toc: [],
          rendererVersion: "v1",
          wordCount: 3,
          readingTimeMinutes: 1,
        },
        baseOrigin,
        now: new Date(t0.getTime() + 800_000),
      });
      const afterPub2 = await repos.posts.listRevisions(post.id);
      expect(afterPub2.revisions[0]).toMatchObject({ reason: "publish", title: "Rev Post V2" });
      const pub2RevDetail = (await repos.posts.findRevisionById(
        post.id,
        afterPub2.revisions[0]!.id,
      ))!;
      expect(pub2RevDetail.excerpt).toBe("Contract body text");

      const pub2NoChange = await repos.posts.publishAtomic({
        id: post.id,
        expectedVersion: pub2.post.version,
        expectedDraftVersion: pub2.post.draftVersion,
        candidateTitle: "Rev Post V2",
        candidateRawSlug: "rev-post-v1",
        candidateExcerptRaw: "Contract body text",
        candidateCoverId: null,
        candidateCategoryId: null,
        candidateAllowComments: false,
        candidatePinned: true,
        candidatePublishedAt: t0.toISOString(),
        candidateDoc: sampleDoc,
        tagIds: [],
        rendered: {
          html: "<p>Contract body text</p>",
          text: "Contract body text",
          toc: [],
          rendererVersion: "v1",
          wordCount: 3,
          readingTimeMinutes: 1,
        },
        baseOrigin,
        now: new Date(t0.getTime() + 810_000),
      });
      expect((await repos.posts.listRevisions(post.id)).revisions).toHaveLength(
        afterPub2.revisions.length,
      );

      // 6. Media/category/tag referenced only by old revision can be deleted, then restore reconciles with warnings
      expect(
        await repos.media.markDeletingIfUnusedAtomic(coverMedia.id, baseOrigin),
      ).not.toBeNull();
      expect(await repos.media.deleteById(coverMedia.id)).toBe(true);
      expect(
        await repos.media.markDeletingIfUnusedAtomic(inlineMedia.id, baseOrigin),
      ).not.toBeNull();
      expect(await repos.media.deleteById(inlineMedia.id)).toBe(true);
      await repos.taxonomy.deleteCategory(cat1.id);
      await repos.taxonomy.deleteTag(tagB!.id);

      // Stage custom slug/visibility/password removal in draft before restoring
      const stagedBeforeRestore = await repos.posts.saveDraftAtomic({
        id: post.id,
        input: {
          slug: "staged-keep-slug",
          visibility: "unlisted",
          allowComments: false,
          pinned: false,
          publishedAt: "2027-01-01T00:00:00.000Z",
          expectedVersion: pub2NoChange.post.version,
          expectedDraftVersion: pub2NoChange.post.draftVersion,
        },
        passwordHash: "draft-pw-hash",
        now: new Date(t0.getTime() + 820_000),
        baseOrigin,
      });

      // Stale versions rejected
      await expect(
        repos.posts.restoreRevisionAtomic({
          postId: post.id,
          revisionId: firstPublishRevId,
          expectedVersion: stagedBeforeRestore.version - 1,
          expectedDraftVersion: stagedBeforeRestore.draftVersion,
          baseOrigin,
        }),
      ).rejects.toMatchObject({ code: "version_conflict", status: 409 });
      await expect(
        repos.posts.restoreRevisionAtomic({
          postId: post.id,
          revisionId: firstPublishRevId,
          expectedVersion: stagedBeforeRestore.version,
          expectedDraftVersion: stagedBeforeRestore.draftVersion - 1,
          baseOrigin,
        }),
      ).rejects.toMatchObject({ code: "draft_conflict", status: 409 });

      const restored = await repos.posts.restoreRevisionAtomic({
        postId: post.id,
        revisionId: firstPublishRevId,
        expectedVersion: stagedBeforeRestore.version,
        expectedDraftVersion: stagedBeforeRestore.draftVersion,
        baseOrigin,
        now: new Date(t0.getTime() + 900_000),
      });
      expect(restored.warnings).toEqual({
        droppedCover: true,
        droppedCategory: true,
        droppedTagCount: 1,
        droppedMediaCount: 1,
      });
      // Live post untouched, draft updated with reconciled fields + preserved staged settings
      expect(restored.post.version).toBe(stagedBeforeRestore.version);
      expect(restored.post.draftVersion).toBe(stagedBeforeRestore.draftVersion + 1);
      expect(restored.post.title).toBe("Rev Post V2");
      expect(restored.post.draftPasswordHash).toBe("draft-pw-hash");
      expect(restored.post.draftSnapshotJson).toMatchObject({
        title: "Rev Post V1",
        excerpt: "V1 excerpt",
        coverMediaId: null,
        categoryId: null,
        tagIds: [tagA!.id],
        slug: "staged-keep-slug",
        visibility: "unlisted",
        allowComments: false,
        pinned: false,
        publishedAt: "2027-01-01T00:00:00.000Z",
      });
      expect(restored.post.draftSnapshotJson?.contentJson.content).toHaveLength(1);

      const revsAfterRestore = await repos.posts.listRevisions(post.id);
      expect(revsAfterRestore.revisions[0]).toMatchObject({
        reason: "pre_restore",
        title: "Rev Post V2",
      });

      // Restoring the same revision again is a no-op (no new pre_restore, no draftVersion bump)
      const noopRestore = await repos.posts.restoreRevisionAtomic({
        postId: post.id,
        revisionId: firstPublishRevId,
        expectedVersion: restored.post.version,
        expectedDraftVersion: restored.post.draftVersion,
        baseOrigin,
        now: new Date(t0.getTime() + 910_000),
      });
      expect(noopRestore.post.draftVersion).toBe(restored.post.draftVersion);
      expect(noopRestore.warnings).toEqual(restored.warnings);
      expect((await repos.posts.listRevisions(post.id)).revisions).toHaveLength(
        revsAfterRestore.revisions.length,
      );

      // Unresolved draftConflict blocks restore with 409 draft_conflict
      await repos.posts.updateWithVersion(post.id, restored.post.version, { title: "Bumped Live" });
      const conflicted = (await repos.posts.findById(post.id))!;
      await expect(
        repos.posts.restoreRevisionAtomic({
          postId: post.id,
          revisionId: firstPublishRevId,
          expectedVersion: conflicted.version,
          expectedDraftVersion: conflicted.draftVersion,
          baseOrigin,
        }),
      ).rejects.toMatchObject({ code: "draft_conflict", status: 409 });

      // Discarding draft on published post keeps revisions intact
      await repos.posts.discardDraftAtomic(post.id, {
        expectedStatus: "published",
        expectedVersion: conflicted.version,
        expectedDraftVersion: conflicted.draftVersion,
      });
      expect((await repos.posts.listRevisions(post.id)).revisions.length).toBeGreaterThan(0);

      // 7. Auto-revision cap at 30 on a draft post, preserving permanent revisions + hasMore pagination
      const draftCreated = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "",
        contentJson: { type: "doc", attrs: { v: 3 }, content: [{ type: "paragraph" }] },
        input: {
          title: "",
          slug: "rev-draft-cap",
          excerpt: "",
          status: "draft",
          visibility: "public",
          pinned: false,
          allowComments: true,
        },
        now: t0,
      });
      if (draftCreated.kind !== "created") throw new Error("Expected created");
      let curDraft = draftCreated.post;

      // Empty draft save skips auto revision
      curDraft = await repos.posts.saveDraftAtomic({
        id: curDraft.id,
        input: { title: "   " },
        now: new Date(t0.getTime() + 600_000),
      });
      expect((await repos.posts.listRevisions(curDraft.id)).revisions).toHaveLength(0);

      // Add a permanent manual revision + 32 auto revisions (each save records its predecessor) -> cap keeps 30 auto + 1 manual = 31
      curDraft = await repos.posts.saveDraftAtomic({
        id: curDraft.id,
        input: { title: "Initial draft", contentJson: sampleDoc },
        now: new Date(t0.getTime() + 1_000_000),
      });
      const keptManual = await repos.posts.createRevisionAtomic({
        postId: curDraft.id,
        label: "Keep me",
        now: new Date(t0.getTime() + 1_000_500),
      });
      for (let i = 1; i <= 33; i++) {
        curDraft = await repos.posts.saveDraftAtomic({
          id: curDraft.id,
          input: { title: `Draft Auto ${i}` },
          now: new Date(t0.getTime() + 1_000_500 + i * 300_000),
        });
      }
      const cappedList = await repos.posts.listRevisions(curDraft.id, { limit: 100 });
      expect(cappedList.hasMore).toBe(false);
      expect(cappedList.revisions).toHaveLength(31);
      expect(cappedList.revisions.filter((r) => r.reason === "auto")).toHaveLength(30);
      expect(cappedList.revisions.some((r) => r.id === keptManual.id)).toBe(true);

      const page10 = await repos.posts.listRevisions(curDraft.id, { limit: 10 });
      expect(page10.revisions).toHaveLength(10);
      expect(page10.hasMore).toBe(true);

      // Cross-post scoping
      expect(await repos.posts.findRevisionById(post.id, keptManual.id)).toBeUndefined();
      expect(await repos.posts.deleteRevision(post.id, keptManual.id)).toBe(false);
      await expect(
        repos.posts.restoreRevisionAtomic({
          postId: curDraft.id,
          revisionId: firstPublishRevId,
          expectedVersion: curDraft.version,
          expectedDraftVersion: curDraft.draftVersion,
        }),
      ).rejects.toMatchObject({ code: "revision_not_found", status: 404 });

      // Restore on standalone draft post updates draft fields + tags + records pre_restore
      const draftRestored = await repos.posts.restoreRevisionAtomic({
        postId: curDraft.id,
        revisionId: keptManual.id,
        expectedVersion: curDraft.version,
        expectedDraftVersion: curDraft.draftVersion,
        now: new Date(t0.getTime() + 20_000_000),
      });
      expect(draftRestored.post.title).toBe("Initial draft");
      expect(draftRestored.post.draftVersion).toBe(curDraft.draftVersion + 1);

      // Archived post cannot be restored
      await repos.posts.updateWithVersion(curDraft.id, draftRestored.post.version, {
        status: "archived",
      });
      const archived = (await repos.posts.findById(curDraft.id))!;
      await expect(
        repos.posts.restoreRevisionAtomic({
          postId: archived.id,
          revisionId: keptManual.id,
          expectedVersion: archived.version,
          expectedDraftVersion: archived.draftVersion,
        }),
      ).rejects.toMatchObject({ code: "version_conflict", status: 409 });

      // Delete single revision works; soft-delete cleans up all revisions
      expect(await repos.posts.deleteRevision(post.id, manualRev.id)).toBe(true);
      expect(await repos.posts.findRevisionById(post.id, manualRev.id)).toBeUndefined();

      await repos.posts.deleteAtomic(post.id, baseOrigin);
      await expect(repos.posts.listRevisions(post.id)).rejects.toMatchObject({
        code: "not_found",
        status: 404,
      });
      expect(await repos.posts.findRevisionById(post.id, firstPublishRevId)).toBeUndefined();

      // Standalone draft discard deletes all revisions
      const discardableDraft = await repos.posts.createAtomic({
        authorId: admin.id,
        title: "Discardable",
        contentJson: sampleDoc,
        input: {
          title: "Discardable",
          slug: "rev-discardable",
          excerpt: "",
          status: "draft",
          visibility: "public",
          pinned: false,
          allowComments: true,
        },
        now: t0,
      });
      if (discardableDraft.kind !== "created") throw new Error("Expected created");
      const discardRev = await repos.posts.createRevisionAtomic({
        postId: discardableDraft.post.id,
        label: "Temp",
      });
      const discarded = await repos.posts.discardDraftAtomic(discardableDraft.post.id, {
        expectedStatus: "draft",
        expectedVersion: discardableDraft.post.version,
        expectedDraftVersion: discardableDraft.post.draftVersion,
      });
      expect(discarded.deleted).toBe(true);
      expect(
        await repos.posts.findRevisionById(discardableDraft.post.id, discardRev.id),
      ).toBeUndefined();

      await repos.posts.deleteAtomic(archived.id);
      await repos.taxonomy.deleteTag(tagA!.id);
    });
  });
}

registerRepositoryContractSuite("sqlite", async () => {
  const dir = mkdtempSync(join(tmpdir(), "penria-contract-sqlite-"));
  const client = openSqlite(join(dir, "penria.db"));
  client.migrate(defaultMigrationsFolder());
  return {
    repos: createSqliteRepositories(client.db),
    async cleanup() {
      await client.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
});

const pgUrl = process.env.PENRIA_TEST_POSTGRES_URL;
if (pgUrl) {
  registerRepositoryContractSuite("postgres", async () => {
    // Isolate each test run in a dedicated schema so public and drizzle schemas are never modified.
    const schemaName = `penria_test_${randomBytes(6).toString("hex")}`;
    const adminClient = await openPostgres({ url: pgUrl });
    let client: Awaited<ReturnType<typeof openPostgres>> | undefined;
    try {
      await adminClient.pool.query(`CREATE SCHEMA "${schemaName}"`);
      client = await openPostgres({ url: pgUrl, searchPath: schemaName });
      await client.migrate(defaultPostgresMigrationsFolder(), { migrationsSchema: schemaName });
    } catch (error) {
      try {
        await client?.close();
      } finally {
        try {
          await adminClient.pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
        } finally {
          await adminClient.close();
        }
      }
      throw error;
    }
    return {
      repos: createPostgresRepositories(client.db),
      async cleanup() {
        try {
          await client.close();
        } finally {
          try {
            await adminClient.pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
          } finally {
            await adminClient.close();
          }
        }
      },
    };
  });
}
