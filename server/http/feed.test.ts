import { describe, expect, it, vi } from "vitest";

const hasPublicMoments = vi.fn(async () => true);
const listPages = vi.fn(async () => [{ slug: "message", updatedAt: new Date(0) }]);
const older = {
  id: "01JOLDER",
  slug: "older-post",
  title: "Older Post",
  excerpt: "Old excerpt",
  contentHtml: "<p>Old\x0btext</p>",
  categoryId: null,
  publishedAt: new Date("2025-01-01T00:00:00.000Z"),
  createdAt: new Date("2025-01-01T00:00:00.000Z"),
  updatedAt: new Date("2025-01-02T00:00:00.000Z"),
};

const newer = {
  id: "01JNEWER",
  slug: "newer-post",
  title: "Newer Post",
  excerpt: "New excerpt",
  contentHtml: "<p>New</p>",
  categoryId: null,
  publishedAt: new Date("2026-06-15T12:00:00.000Z"),
  createdAt: new Date("2026-06-15T12:00:00.000Z"),
  updatedAt: new Date("2026-06-16T08:30:00.000Z"),
};

const listPublishedSummaries = vi.fn(async () => [newer]);
const listFeedPosts = vi.fn(async () => [newer, older]);

vi.mock("./runtime", () => ({
  getRuntime: async () => ({
    config: { server: { baseUrl: "https://blog.example.com" } },
    posts: { reconcileScheduledIfDue: async () => false },
    getSiteSettings: async () => ({
      title: "Penria",
      description: "Journal",
      defaultLocale: "en",
      author: "Editor",
      rssFullText: true,
    }),
    taxonomy: { getPublic: async () => ({ categories: [], tags: [] }) },
    moments: { hasPublicMoments },
    repositories: {
      pages: { list: listPages },
      taxonomy: { listCategories: async () => [] },
      posts: {
        listPublishedSummaries,
        listFeedPosts,
      },
      admins: { findPrimaryAdmin: async () => ({ name: "Editor" }) },
    },
  }),
}));

import { atom, rss, sitemap } from "./feed";

describe("RSS, Atom, and sitemap feeds", () => {
  it("uses the latest post timestamp and strips XML control characters", async () => {
    const rssRes = await rss(new Request("https://blog.example.com/rss.xml"));
    const rssXml = await rssRes.text();
    expect(rssXml).toContain(`<lastBuildDate>${newer.publishedAt.toUTCString()}</lastBuildDate>`);
    expect(rssXml).not.toContain("\x0b");

    const atomRes = await atom(new Request("https://blog.example.com/atom.xml"));
    const atomXml = await atomRes.text();
    expect(listFeedPosts.mock.calls).toEqual([[20], [20]]);
    expect(atomXml).toContain(`<updated>${newer.updatedAt.toISOString()}</updated>`);
    expect(atomXml).not.toContain("\x0b");
  });

  it("includes published standalone pages and only advertises a populated public timeline", async () => {
    const req = new Request("https://blog.example.com/sitemap.xml");
    const xml = await (await sitemap(req)).text();
    expect(xml).toContain("/moments</loc>");
    expect(xml).toContain("/message</loc>");
    expect(xml).toContain("/posts/newer-post</loc>");
    expect(listPublishedSummaries).toHaveBeenCalledWith();
    expect(listPages).toHaveBeenCalledWith({ publishedOnly: true });
    hasPublicMoments.mockResolvedValueOnce(false);
    expect(await (await sitemap(req)).text()).not.toContain("/moments");
  });
});
