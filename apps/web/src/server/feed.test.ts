import { describe, expect, it, vi } from "vitest";

const hasPublicMoments = vi.fn(async () => true);
const listPages = vi.fn(async () => [{ slug: "message", updatedAt: new Date(0) }]);
const olderPinned = {
  id: "01JOLDER",
  slug: "pinned-old",
  title: "Pinned Older Post",
  excerpt: "Old excerpt",
  contentHtml: "<p>Old\x0btext</p>",
  categoryId: null,
  pinned: true,
  publishedAt: new Date("2025-01-01T00:00:00.000Z"),
  createdAt: new Date("2025-01-01T00:00:00.000Z"),
  updatedAt: new Date("2025-01-02T00:00:00.000Z"),
};

const newerUnpinned = {
  id: "01JNEWER",
  slug: "newer-post",
  title: "Newer Post",
  excerpt: "New excerpt",
  contentHtml: "<p>New</p>",
  categoryId: null,
  pinned: false,
  publishedAt: new Date("2026-06-15T12:00:00.000Z"),
  createdAt: new Date("2026-06-15T12:00:00.000Z"),
  updatedAt: new Date("2026-06-16T08:30:00.000Z"),
};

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
    getPublicTaxonomy: async () => ({ categories: [], tags: [] }),
    moments: { hasPublicMoments },
    repositories: {
      pages: { list: listPages },
      taxonomy: { listCategories: async () => [] },
      posts: {
        listPublishedSummaries: async () => [newerUnpinned],
        listPublished: async () => [olderPinned, newerUnpinned],
      },
      admins: { findPrimaryAdmin: async () => ({ name: "Editor" }) },
    },
  }),
}));

import { atom, rss, sitemap } from "./feed";

describe("RSS, Atom, and sitemap feeds", () => {
  it("uses the latest post timestamp regardless of pinned order and strips XML control characters", async () => {
    const rssRes = await rss(new Request("https://blog.example.com/rss.xml"));
    const rssXml = await rssRes.text();
    expect(rssXml).toContain(
      `<lastBuildDate>${newerUnpinned.publishedAt.toUTCString()}</lastBuildDate>`,
    );
    expect(rssXml).not.toContain("\x0b");

    const atomRes = await atom(new Request("https://blog.example.com/atom.xml"));
    const atomXml = await atomRes.text();
    expect(atomXml).toContain(`<updated>${newerUnpinned.updatedAt.toISOString()}</updated>`);
    expect(atomXml).not.toContain("\x0b");
  });

  it("includes published standalone pages and only advertises a populated public timeline", async () => {
    const req = new Request("https://blog.example.com/sitemap.xml");
    const xml = await (await sitemap(req)).text();
    expect(xml).toContain("/moments</loc>");
    expect(xml).toContain("/message</loc>");
    expect(xml).toContain("/posts/newer-post</loc>");
    expect(listPages).toHaveBeenCalledWith({ publishedOnly: true });
    hasPublicMoments.mockResolvedValueOnce(false);
    expect(await (await sitemap(req)).text()).not.toContain("/moments");
  });
});
