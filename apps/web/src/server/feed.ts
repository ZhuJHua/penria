import { createHash } from "node:crypto";
import { getRuntime } from "./runtime";

function stripInvalidXmlChars(value: string) {
  return value.replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "");
}

function xml(value: string) {
  return stripInvalidXmlChars(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function xmlAttr(value: string) {
  return xml(value).replaceAll('"', "&quot;");
}

function cdata(value: string) {
  return `<![CDATA[${stripInvalidXmlChars(value).replaceAll("]]>", "]]]]><![CDATA[>")}]]>`;
}

function publicText(request: Request, body: string, type: string) {
  const etag = `"${createHash("sha256").update(body).digest("hex")}"`;
  const headers = {
    "Content-Type": `${type}; charset=utf-8`,
    "Cache-Control": "public, max-age=0, must-revalidate",
    ETag: etag,
  };
  return request.headers.get("if-none-match") === etag
    ? new Response(null, { status: 304, headers })
    : new Response(body, { headers });
}

function maxTimestamp(dates: readonly Date[]): Date | null {
  let latest = 0;
  for (const dt of dates) {
    const ms = dt.getTime();
    if (ms > latest) latest = ms;
  }
  return latest > 0 ? new Date(latest) : null;
}

export async function rss(request: Request) {
  const runtime = await getRuntime();
  await runtime.posts.reconcileScheduledIfDue();
  const [{ title, description, defaultLocale, rssFullText }, rawCategories, published] =
    await Promise.all([
      runtime.getSiteSettings(),
      runtime.repositories.taxonomy.listCategories(),
      runtime.repositories.posts.listPublished(),
    ]);
  const { baseUrl } = runtime.config.server;
  const categories = new Map(rawCategories.map((c) => [c.id, c]));
  const lastBuild = (
    maxTimestamp(published.map((p) => p.publishedAt ?? p.updatedAt)) ?? new Date()
  ).toUTCString();

  const items = published.map((post) => {
    const url = xml(new URL(`/posts/${encodeURIComponent(post.slug)}`, baseUrl).href);
    const category = post.categoryId ? categories.get(post.categoryId) : undefined;
    const fullContent = rssFullText
      ? `<content:encoded>${cdata(post.contentHtml)}</content:encoded>`
      : "";
    return `<item><title>${xml(post.title)}</title><link>${url}</link><guid isPermaLink="false">${xml(post.id)}</guid>${category ? `<category>${xml(category.name)}</category>` : ""}<description>${xml(post.excerpt)}</description>${fullContent}${post.publishedAt ? `<pubDate>${post.publishedAt.toUTCString()}</pubDate>` : ""}</item>`;
  });

  const ns = rssFullText ? ' xmlns:content="http://purl.org/rss/1.0/modules/content/"' : "";
  return publicText(
    request,
    `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"${ns}><channel><title>${xml(title)}</title><link>${xml(baseUrl)}</link><description>${xml(description)}</description><language>${defaultLocale}</language><lastBuildDate>${lastBuild}</lastBuildDate>${items.join("\n")}</channel></rss>`,
    "application/rss+xml",
  );
}

export async function atom(request: Request) {
  const runtime = await getRuntime();
  await runtime.posts.reconcileScheduledIfDue();
  const [{ title, description, author, rssFullText }, rawCategories, published, primaryAdmin] =
    await Promise.all([
      runtime.getSiteSettings(),
      runtime.repositories.taxonomy.listCategories(),
      runtime.repositories.posts.listPublished(),
      runtime.repositories.admins.findPrimaryAdmin(),
    ]);
  const { baseUrl } = runtime.config.server;
  const categories = new Map(rawCategories.map((c) => [c.id, c]));
  const updated = (maxTimestamp(published.map((p) => p.updatedAt)) ?? new Date()).toISOString();
  const feedUrl = new URL("/atom.xml", baseUrl).href;
  const siteUrl = new URL("/", baseUrl).href;
  const authorName = author || primaryAdmin?.name || title;

  const entries = published.map((post) => {
    const url = new URL(`/posts/${encodeURIComponent(post.slug)}`, baseUrl).href;
    const category = post.categoryId ? categories.get(post.categoryId) : undefined;
    const publishedIso = (post.publishedAt ?? post.createdAt).toISOString();
    const content = rssFullText ? `<content type="html">${xml(post.contentHtml)}</content>` : "";
    return `<entry><id>urn:penria:post:${xml(post.id)}</id><title>${xml(post.title)}</title><link href="${xmlAttr(url)}" rel="alternate" type="text/html"/><published>${publishedIso}</published><updated>${post.updatedAt.toISOString()}</updated>${category ? `<category term="${xmlAttr(category.slug)}" label="${xmlAttr(category.name)}"/>` : ""}<summary>${xml(post.excerpt)}</summary>${content}</entry>`;
  });

  return publicText(
    request,
    `<?xml version="1.0" encoding="UTF-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom"><id>${xml(feedUrl)}</id><title>${xml(title)}</title><subtitle>${xml(description)}</subtitle><updated>${updated}</updated><author><name>${xml(authorName)}</name></author><link href="${xmlAttr(feedUrl)}" rel="self" type="application/atom+xml"/><link href="${xmlAttr(siteUrl)}" rel="alternate" type="text/html"/>${entries.join("\n")}</feed>`,
    "application/atom+xml",
  );
}

export async function sitemap(request: Request) {
  const runtime = await getRuntime();
  await runtime.posts.reconcileScheduledIfDue();
  const { baseUrl } = runtime.config.server;
  const [published, { categories, tags }, pages, hasMoments] = await Promise.all([
    runtime.repositories.posts.listPublishedSummaries(),
    runtime.getPublicTaxonomy(),
    runtime.repositories.pages.list({ publishedOnly: true }),
    runtime.moments.hasPublicMoments(),
  ]);

  const latestUpdated = maxTimestamp(published.map((p) => p.updatedAt))?.toISOString();
  const urls: { loc: string; lastmod?: string }[] = [
    { loc: new URL("/", baseUrl).href, lastmod: latestUpdated },
    { loc: new URL("/archives", baseUrl).href },
    { loc: new URL("/categories", baseUrl).href },
    { loc: new URL("/about", baseUrl).href },
    ...(hasMoments ? [{ loc: new URL("/moments", baseUrl).href }] : []),
    ...pages.map((page) => ({
      loc: new URL(`/${page.slug}`, baseUrl).href,
      lastmod: page.updatedAt.toISOString(),
    })),
    ...published.map((post) => ({
      loc: new URL(`/posts/${encodeURIComponent(post.slug)}`, baseUrl).href,
      lastmod: post.updatedAt.toISOString(),
    })),
    ...categories
      .filter((c) => c.totalPostCount > 0)
      .map((c) => ({ loc: new URL(`/categories/${encodeURIComponent(c.slug)}`, baseUrl).href })),
    ...tags
      .filter((t) => t.postCount > 0)
      .map((t) => ({ loc: new URL(`/tags/${encodeURIComponent(t.slug)}`, baseUrl).href })),
  ];

  const entries = urls.map(
    (entry) =>
      `<url><loc>${xml(entry.loc)}</loc>${entry.lastmod ? `<lastmod>${entry.lastmod}</lastmod>` : ""}</url>`,
  );

  return publicText(
    request,
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join("\n")}\n</urlset>`,
    "application/xml",
  );
}

export async function robots(request: Request) {
  const runtime = await getRuntime();
  const sitemapUrl = new URL("/sitemap.xml", runtime.config.server.baseUrl).href;
  return publicText(
    request,
    `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /setup\nSitemap: ${sitemapUrl}\n`,
    "text/plain",
  );
}
