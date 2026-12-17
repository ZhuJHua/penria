import { getSchema } from "@tiptap/core";
import { expect, test, vi } from "vitest";
import { docToMarkdown, markdownToPenriaDoc } from "../../shared/editor/markdown";
import {
  createPenriaSchemaExtensions,
  extractLeadHeading,
  extractLocalMediaId,
  extractReferencedMediaIds,
} from "../../shared/editor/schema";
import { normalizePenriaDoc } from "../../shared/editor/tiptap/doc-utils";
import {
  ruleVariants,
  type TiptapDoc,
  type TiptapNode,
  validateTiptapDoc,
} from "../../shared/schema";
import fixture from "./__fixtures__/sample-doc.json";
import {
  countCommentLinks,
  extractMomentMediaIds,
  hasMermaidDiagram,
  hasRenderedMath,
  RENDERER_VERSION,
  renderCommentMarkdown,
  renderCommentMarkdownWithMeta,
  renderDocument,
  renderMomentMarkdown,
  sanitizeFooterHtml,
} from "./index";

function doc(...content: TiptapNode[]): TiptapDoc {
  return { type: "doc", attrs: { v: 3 }, content };
}
const text = (text: string): TiptapNode => ({ type: "text", text });
const heading = (level: number, title: string): TiptapNode => ({
  type: "heading",
  attrs: { level },
  content: [text(title)],
});
const code: TiptapNode = {
  type: "codeBlock",
  attrs: { language: "ts", filename: "hello.ts", highlightLines: [1] },
  content: [text("const greeting = '世界'")],
};
const callout: TiptapNode = {
  type: "callout",
  attrs: { variant: "tip", title: "提示" },
  content: [{ type: "paragraph", content: [text("内容")] }],
};
const checked = validateTiptapDoc(fixture);
if (!checked.success) throw Error(checked.error.path);
const sample = doc(
  ...checked.data.content,
  code,
  callout,
  ...ruleVariants.map(
    (variant): TiptapNode => ({ type: "horizontalRule", attrs: { variant, label: "间隔" } }),
  ),
  {
    type: "paragraph",
    content: [
      ...(["bold", "italic", "strike", "underline", "code"] as const).map((type) => ({
        ...text(type),
        marks: [{ type }],
      })),
      { ...text("highlight"), marks: [{ type: "highlight", attrs: { color: "#fbe7a1" } }] },
      { ...text("link"), marks: [{ type: "link", attrs: { href: "mailto:test@example.com" } }] },
    ],
  },
);

test("Penria document survives the editor schema and renders its semantic nodes and marks", async () => {
  const schema = getSchema(createPenriaSchemaExtensions());
  const pm = schema.nodeFromJSON(sample);
  pm.check();
  expect(validateTiptapDoc(pm.toJSON()).success).toBe(true);
  expect(pm.toJSON()).toMatchObject(sample);
  const { html } = await renderDocument(sample);
  for (const fragment of [
    "<br",
    'class="table-wrap article-table"',
    "<thead>",
    'type="checkbox"',
    "disabled",
    '<figure class="article-figure"',
    '<figure class="article-code" data-code-block data-language="ts">',
    '<figcaption class="code-label mono">',
    "data-copy-code",
    "<video",
    "<audio",
    "download",
    '<aside data-callout="tip">',
    "--shiki-foreground",
    "--shiki-background",
    "--shiki-token-keyword",
    "--shiki-token-string",
    "highlighted",
    "<strong>bold</strong>",
    "<em>italic</em>",
    "<s>strike</s>",
    "<u>underline</u>",
    "<code>code</code>",
    'data-color="#fbe7a1"',
    'href="mailto:test@example.com"',
    ...ruleVariants.map((v) => `data-variant="${v}"`),
  ])
    expect(html).toContain(fragment);
});

test("headings, duplicate anchors and mixed-script reading statistics", async () => {
  const input = doc(
    heading(1, "标题"),
    heading(2, "中文 API"),
    heading(3, "中文 API"),
    heading(4, "中文 API-2"),
    {
      type: "paragraph",
      content: [text("hello"), { ...text("world"), marks: [{ type: "bold" }] }],
    },
  );
  expect(extractLeadHeading(input)).toBe("标题");
  const result = await renderDocument(input, { stripLeadingH1Title: "标题" });
  expect(result.html).not.toContain("<h1");
  expect(result.toc.map((h) => h.id)).toEqual(["中文-api", "中文-api-2", "中文-api-2-2"]);
  expect(result.wordCount).toBe(11);
  expect(result.readingTimeMinutes).toBe(1);
  expect((await renderDocument(doc(heading(1, "字".repeat(251))))).readingTimeMinutes).toBe(2);
});

test("escapes authored HTML and strips disallowed URLs after rendering", async () => {
  const result = await renderDocument(
    doc(
      { type: "image", attrs: { src: "javascript:bad", caption: "<script>alert(1)</script>" } },
      { type: "video", attrs: { src: "bad.mp4", poster: "javascript:bad" } },
      {
        type: "paragraph",
        content: [
          { ...text("<b>"), marks: [{ type: "link", attrs: { href: "data:text/html,hello" } }] },
        ],
      },
    ),
  );
  expect(result.html).not.toMatch(/javascript:|data:text|<script>|<b>/);
  expect(result.html).toContain("&lt;script&gt;");
});

test("highlights additional bundled languages lazily via shiki/langs", async () => {
  for (const [language, source] of [
    ["java", "public class Demo { int x = 1; }"],
    ["kotlin", "val x: Int = 1"],
    ["xml", '<bean id="demo" />'],
    ["php", "<?php echo 1;"],
    ["nginx", "server { listen 80; }"],
  ] as const) {
    const { html } = await renderDocument(
      doc({ type: "codeBlock", attrs: { language }, content: [text(source)] }),
    );
    expect(html, language).toContain(`data-language="${language}"`);
    expect(html, language).toContain("--shiki-");
  }
});

test("unknown and oversized code falls back to escaped text", async () => {
  for (const [language, source] of [
    ["unsupported", "<em>"],
    ["ts", "<em>".repeat(5000)],
  ]) {
    const { html } = await renderDocument(
      doc({ type: "codeBlock", attrs: { language }, content: [text(source!)] }),
    );
    expect(html).toContain("<pre><code>&lt;em&gt;");
    expect(html).not.toContain("--shiki");
  }
});

test("exports portable media links, nested lists, callouts and fenced code", () => {
  const md = docToMarkdown(sample, { mediaPath: (n) => `./media/${n.attrs.src}` });
  for (const fragment of [
    "[报告.pdf](./media/file-x.pdf)",
    "![封面](./media/image-a.png)",
    "> [!TIP] 提示",
    "> 内容",
    '```ts title="hello.ts"',
    "- [ ] t",
    "| h1 | h2 |",
    "上  \n下",
  ])
    expect(md).toContain(fragment);
});

test("renders restricted comment Markdown without raw HTML or external images", () => {
  const md = [
    "Hello **world** and *italics* with `code` and ~~strike~~.",
    "",
    "> A quoted line",
    "",
    "- Item with [link](https://example.com/path)",
    "- Blocked image ![tracker](https://evil.test/pixel.png)",
    "- Raw HTML <script>alert(1)</script> <img src=x onerror=alert(1)>",
    "- Bad scheme [xss](javascript:alert(1))",
  ].join("\n");
  const html = renderCommentMarkdown(md);
  expect(html).toContain("<strong>world</strong>");
  expect(html).toContain("<em>italics</em>");
  expect(html).toContain("<code>code</code>");
  expect(html).toContain("<s>strike</s>");
  expect(html).toContain("<blockquote><p>A quoted line</p></blockquote>");
  expect(html).toContain(
    '<a href="https://example.com/path" rel="ugc nofollow noopener noreferrer" target="_blank">link</a>',
  );
  expect(html).not.toMatch(/<img|<script|href="javascript:/i);
  expect(html).not.toContain("javascript:");
  expect(html).toContain("&lt;script&gt;");

  const mixedLinks = [
    "Check [valid](https://one.test/a?b=1) and **https://two.test/b**.",
    "Ignored `https://inline-code.test` and [bad](javascript:alert(1)) and ![img](https://img.test/a.png).",
    "```",
    "https://fenced-code.test",
    "```",
  ].join("\n");
  expect(countCommentLinks(mixedLinks)).toBe(2);
  expect(renderCommentMarkdownWithMeta(mixedLinks)).toEqual({
    html: renderCommentMarkdown(mixedLinks),
    linkCount: 2,
  });
  const renderedLinks = renderCommentMarkdown("Links: [a](https://a.test) and [b](http://b.test)");
  expect(renderedLinks.match(/<a /g)?.length).toBe(
    countCommentLinks("Links: [a](https://a.test) and [b](http://b.test)"),
  );
});

test("extracts local/same-origin media refs across nodes, video posters, and link marks, and rewrites offline Markdown", () => {
  const origin = "https://blog.example.com";
  expect(extractLocalMediaId("/api/media/01JAAA", origin)).toBe("01JAAA");
  expect(extractLocalMediaId("/api/media/01JAAA?download=1#top", origin)).toBe("01JAAA");
  expect(extractLocalMediaId("../api/media/01JREL", origin)).toBe("01JREL");
  expect(extractLocalMediaId("../../api/media/01JREL2?x=1", origin)).toBe("01JREL2");
  expect(extractLocalMediaId("api/media/01JNOTROOT", origin)).toBeNull();
  expect(extractLocalMediaId("https://blog.example.com/api/media/01JBBB", origin)).toBe("01JBBB");
  expect(extractLocalMediaId("https://evil.example.com/api/media/01JCCC", origin)).toBeNull();
  expect(extractLocalMediaId("//blog.example.com/api/media/01JDDD", origin)).toBeNull();
  expect(extractLocalMediaId("/api/media/a/b", origin)).toBeNull();
  expect(extractLocalMediaId("/api/media/%2e%2e", origin)).toBeNull();

  const mediaDoc = doc(
    {
      type: "video",
      attrs: {
        src: "/api/media/01JVID",
        poster: "https://blog.example.com/api/media/01JPOSTER",
        name: "clip.mp4",
      },
    },
    {
      type: "paragraph",
      content: [
        {
          ...text("Download PDF"),
          marks: [{ type: "link", attrs: { href: "https://blog.example.com/api/media/01JPDF" } }],
        },
        text(" and "),
        {
          ...text("External"),
          marks: [{ type: "link", attrs: { href: "https://other.example/api/media/01JEXT" } }],
        },
      ],
    },
  );

  expect([...extractReferencedMediaIds(mediaDoc, origin)].sort()).toEqual([
    "01JPDF",
    "01JPOSTER",
    "01JVID",
  ]);

  const files: Record<string, string> = {
    "01JVID": "./media/01JVID-clip.mp4",
    "01JPOSTER": "./media/01JPOSTER-poster.webp",
    "01JPDF": "./media/01JPDF-handout.pdf",
  };
  const rewriteUrl = (url: string) => {
    const id = extractLocalMediaId(url, origin);
    return id && files[id] ? files[id] : url;
  };
  const md = docToMarkdown(mediaDoc, { rewriteUrl });
  expect(md).toContain("[clip.mp4](./media/01JVID-clip.mp4)");
  expect(md).toContain("![clip.mp4](./media/01JPOSTER-poster.webp)");
  expect(md).toContain("[Download PDF](./media/01JPDF-handout.pdf)");
  expect(md).toContain("[External](https://other.example/api/media/01JEXT)");
  expect(md).not.toContain("https://blog.example.com/api/media/");
  expect(md).not.toContain("/api/media/01JVID");
});

test("SSR math preserves accessible MathML, vector paths and restricted styles", async () => {
  const formula = String.raw`\sqrt{a}+\xrightarrow{b}\begin{pmatrix}a&b\\c&d\end{pmatrix}`;
  for (const language of ["math", "latex", "katex", ""]) {
    const { html } = await renderDocument(
      doc(
        language
          ? { type: "codeBlock", attrs: { language }, content: [text(formula)] }
          : { type: "paragraph", content: [text(`$$${formula}$$`)] },
      ),
    );
    expect(hasRenderedMath(html)).toBe(true);
    for (const part of [
      'class="katex-display"',
      "<msqrt>",
      "<mtable",
      "<mover>",
      "<svg",
      "viewBox=",
      "preserveAspectRatio=",
      "<path d=",
      'style="height:',
      'encoding="application/x-tex"',
    ])
      expect(html).toContain(part);
  }
});

test("inline math handles marks, escaped dollars, whitespace, number-led formulas, and currency", async () => {
  const { html, text: original } = await renderDocument(
    doc({ type: "paragraph", content: [text("Test $x^2$ and $y$")] }),
  );
  expect(html.match(/class="katex"/g)).toHaveLength(2);
  expect(original).toContain("$x^2$");

  for (const [value, count] of [
    ["$2x+1$", 1],
    ["$1+1=2$", 1],
    ["$2x$+$y$", 2],
    ["Pay $100 for $2x$ and $12.50 for $y$", 2],
    ["$100", 0],
    ["It costs $100 and $200.", 0],
    ["$12.50", 0],
    [String.raw`\$x$`, 0],
    ["$ x$", 0],
    ["$x $", 0],
    ["$x\ny$", 0],
    ["a $$x$$ b", 0],
  ] as const) {
    const rendered = (await renderDocument(doc({ type: "paragraph", content: [text(value)] })))
      .html;
    expect(rendered.match(/class="katex"/g) ?? [], value).toHaveLength(count);
    if (value.startsWith("Pay")) {
      expect(rendered).toContain("Pay $100 for ");
      expect(rendered).toContain("and $12.50 for ");
    }
  }

  expect(
    hasRenderedMath(
      (
        await renderDocument(
          doc(
            {
              type: "paragraph",
              content: [
                {
                  ...text("$x$"),
                  marks: [{ type: "link", attrs: { href: "https://example.org" } }],
                },
                { ...text("$x$"), marks: [{ type: "code" }] },
              ],
            },
            { type: "codeBlock", content: [text("$x$")] },
          ),
        )
      ).html,
    ),
  ).toBe(false);
});

test("untrusted TeX cannot create links, style injections or active HTML", async () => {
  const { html } = await renderDocument(
    doc({
      type: "paragraph",
      content: [text("$\\href{javascript:bad}{x}+\\htmlStyle{position:fixed}{x}$")],
    }),
  );
  expect(html).not.toMatch(/<a\b|href=|style="[^"]*fixed|<script/);
});

test("mermaid keeps escaped source and one label", async () => {
  const { html } = await renderDocument(
    doc({ type: "codeBlock", attrs: { language: "mermaid" }, content: [text("a --> b<script>")] }),
  );
  expect(hasMermaidDiagram(html)).toBe(true);
  expect(html).toContain('<figure class="article-code" data-code-block data-language="mermaid">');
  expect(html.match(/>mermaid</g)).toHaveLength(1);
  expect(html).toContain("&lt;script&gt;");
});

test("moment images are opt-in, enforce safe URLs, and preserve balanced or escaped parentheses", () => {
  const source =
    '!["<](/api/media/abc) ![ok](https://example.org/x) ![bad](javascript:bad) ![bad](//other.org) ![bad](/api/media/../x)';
  const html = renderMomentMarkdown(source);
  expect(html.match(/<img/g)).toHaveLength(2);
  expect(html).toContain('loading="lazy"');
  expect(html).toContain('alt="&quot;&lt;"');
  expect(renderCommentMarkdown(source)).not.toContain("<img");
  expect([
    ...extractMomentMediaIds(
      "![](https://blog.org/api/media/abc) ![](https://evil.org/api/media/cde) `![](/api/media/no)`",
      "https://blog.org",
    ),
  ]).toEqual(["abc"]);

  const parens = String.raw`![shot](https://cdn.example.org/shot(1).png) ![x](https://blog.org/api/media/abc?q=(a(b))) ![](https://blog.org/api/media/xyz?q=\(1\))`;
  const parenHtml = renderMomentMarkdown(parens);
  expect(parenHtml).toContain('src="https://cdn.example.org/shot(1).png"');
  expect(parenHtml).toContain('abc?q=(a(b))"');
  expect(parenHtml).toContain('xyz?q=(1)"');
  expect([...extractMomentMediaIds(parens, "https://blog.org")]).toEqual(["abc", "xyz"]);
  expect(renderMomentMarkdown("![](https://blog.org/a(b)")).not.toContain("<img");
  expect(renderCommentMarkdown(parens)).not.toContain("<img");

  const fencedAndPrefixed = [
    "```md",
    "![ignored](/api/media/fenced)",
    "```",
    "> ![quoted](/api/media/q1)",
    "* ![bullet](/api/media/b1) *not italic*",
    "1. ![ordered](/api/media/o1)",
    "![broken](/api/media/a(b ![recovered](/api/media/r1)",
    "![creds](https://user:pass@blog.org/api/media/no)",
  ].join("\n");
  expect([...extractMomentMediaIds(fencedAndPrefixed, "https://blog.org")]).toEqual([
    "q1",
    "b1",
    "o1",
    "r1",
  ]);
});

test("sanitizeFooterHtml preserves safe ICP links and strips scripts, handlers, and styles", () => {
  const dirty =
    '<a href="https://beian.miit.gov.cn/" target="_blank" onclick="alert(1)" style="color:red">粤ICP备2024000000号</a><script>alert(1)</script><img src="https://example.com/badge.png" onerror="x()" alt="备案"><a href="javascript:alert(1)">bad</a>';
  const clean = sanitizeFooterHtml(dirty);
  expect(clean).toContain('href="https://beian.miit.gov.cn/"');
  expect(clean).toContain('rel="noopener noreferrer"');
  expect(clean).toContain('loading="lazy"');
  expect(clean).not.toContain("<script");
  expect(clean).not.toContain("onclick");
  expect(clean).not.toContain("onerror");
  expect(clean).not.toContain("style=");
  expect(clean).not.toContain("javascript:");
});

test("rich content blocks validate, normalize, track media refs, and render clean C2 SSR HTML", async () => {
  const richDoc = doc(
    {
      type: "audio",
      attrs: {
        src: "/api/media/01JAUDIO",
        mediaId: "01JAUDIO",
        title: "雨夜的东京",
        artist: "Field Recording",
        cover: "/api/media/01JCOVER",
      },
    },
    {
      type: "video",
      attrs: {
        src: "/api/media/01JVIDEO",
        mediaId: "01JVIDEO",
        widthPercent: 75,
        poster: "/api/media/01JPOSTER",
        caption: "傍晚窗边一遍过录音",
      },
    },
    {
      type: "details",
      attrs: { open: true },
      content: [
        { type: "detailsSummary", content: [text("调弦与指法备忘")] },
        {
          type: "detailsContent",
          content: [{ type: "paragraph", content: [text("DADGAD 变调夹二品")] }],
        },
      ],
    },
    {
      type: "tabs",
      content: [
        {
          type: "tabPanel",
          attrs: { label: "TypeScript" },
          content: [
            {
              type: "codeBlock",
              attrs: { language: "ts", filename: null, highlightLines: null },
              content: [text("const bpm = 120;")],
            },
          ],
        },
        {
          type: "tabPanel",
          attrs: { label: "说明" },
          content: [{ type: "paragraph", content: [text("纯正文面板")] }],
        },
      ],
    },
    {
      type: "columns",
      attrs: { cols: 2 },
      content: [
        { type: "column", content: [{ type: "paragraph", content: [text("左栏")] }] },
        { type: "column", content: [{ type: "paragraph", content: [text("右栏")] }] },
      ],
    },
  );

  expect(validateTiptapDoc(richDoc).success).toBe(true);
  const normalized = normalizePenriaDoc(richDoc);
  expect(validateTiptapDoc(normalized).success).toBe(true);
  expect(normalized.content.map((n) => n.type)).toEqual([
    "audio",
    "video",
    "details",
    "tabs",
    "columns",
  ]);
  expect([...extractReferencedMediaIds(richDoc)].sort()).toEqual([
    "01JAUDIO",
    "01JCOVER",
    "01JPOSTER",
    "01JVIDEO",
  ]);

  const { html, rendererVersion } = await renderDocument(richDoc);
  expect(rendererVersion).toBe("v2");
  expect(RENDERER_VERSION).toBe("v2");
  for (const fragment of [
    'class="audio-card"',
    "data-audio-player",
    'data-title="雨夜的东京"',
    'data-artist="Field Recording"',
    'class="audio-cover-img"',
    'src="/api/media/01JCOVER"',
    '<audio controls preload="metadata" src="/api/media/01JAUDIO">',
    'class="article-figure article-video"',
    'data-width-percent="75"',
    '<video controls playsinline preload="metadata" poster="/api/media/01JPOSTER">',
    "<figcaption>傍晚窗边一遍过录音</figcaption>",
    '<details class="article-details" data-details open>',
    '<summary class="details-summary"><span>调弦与指法备忘</span></summary>',
    '<div class="article-tabs" data-tabs>',
    '<div class="tabs-bar">',
    'data-single-code="true"',
    '<div class="article-columns" data-columns>',
    '<div class="columns-grid" data-cols="2">',
  ]) {
    expect(html).toContain(fragment);
  }

  // Reject mismatched columns count and malformed details
  expect(
    validateTiptapDoc(
      doc({
        type: "columns",
        attrs: { cols: 3 },
        content: [
          { type: "column", content: [{ type: "paragraph" }] },
          { type: "column", content: [{ type: "paragraph" }] },
        ],
      }),
    ).success,
  ).toBe(false);
  expect(
    validateTiptapDoc(
      doc({
        type: "details",
        attrs: { open: false },
        content: [{ type: "detailsSummary", content: [text("Only summary")] }],
      }),
    ).success,
  ).toBe(false);
});

test("Penria Markdown directive dialect round-trips nested containers and preserves fenced code", () => {
  const input = doc(
    {
      type: "audio",
      attrs: {
        src: "./rain.mp3",
        name: "雨夜的东京",
        mediaId: null,
        title: "雨夜的东京",
        artist: "Field Recording",
        cover: "./cover.webp",
      },
    },
    {
      type: "video",
      attrs: {
        src: "./walk.mp4",
        name: null,
        mediaId: null,
        widthPercent: 75,
        poster: "./walk.jpg",
        caption: "东京散步",
      },
    },
    {
      type: "tabs",
      content: [
        {
          type: "tabPanel",
          attrs: { label: "补充 [含括号]" },
          content: [
            {
              type: "details",
              attrs: { open: true },
              content: [
                { type: "detailsSummary", content: [text("查看原始数据")] },
                {
                  type: "detailsContent",
                  content: [
                    {
                      type: "codeBlock",
                      attrs: { language: "markdown", filename: null, highlightLines: null },
                      content: [text(":::details[not-a-directive]\nliteral\n:::")],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: "tabPanel",
          attrs: { label: "双栏" },
          content: [
            {
              type: "columns",
              attrs: { cols: 2 },
              content: [
                { type: "column", content: [{ type: "paragraph", content: [text("左栏")] }] },
                { type: "column", content: [{ type: "paragraph", content: [text("右栏")] }] },
              ],
            },
          ],
        },
      ],
    },
    {
      type: "paragraph",
      content: [text("::not-a-directive literal line")],
    },
  );

  const md = docToMarkdown(input, { dialect: "penria" });
  expect(md).toContain(
    '::audio{src="./rain.mp3" title="雨夜的东京" artist="Field Recording" cover="./cover.webp"}',
  );
  expect(md).toContain('::video{src="./walk.mp4" poster="./walk.jpg" width=75 caption="东京散步"}');
  expect(md).toContain(":::::tabs");
  expect(md).toContain("::::tab[补充 [含括号\\]]");
  expect(md).toContain(":::details[查看原始数据]{open}");
  expect(md).toContain("\\::not-a-directive literal line");

  const parsed = markdownToPenriaDoc(md);
  expect(validateTiptapDoc(parsed).success).toBe(true);
  expect(docToMarkdown(parsed, { dialect: "penria" })).toBe(md);

  // Backslash & unclosed backtick inputs stay linear-time (no ReDoS / O(N^2))
  const start = performance.now();
  const nasty = [
    `\`\`\`ts title="${"\\".repeat(200)}`,
    "```",
    `![${"\\".repeat(200)}](https://example.com/a.png`,
    "`".repeat(2000),
  ].join("\n\n");
  const parsedNasty = markdownToPenriaDoc(nasty);
  expect(validateTiptapDoc(parsedNasty).success).toBe(true);
  expect(performance.now() - start).toBeLessThan(200);
});

test("malformed nested tabs and columns consume each container once", () => {
  const input = `${":::tabs\n:::columns\n".repeat(30)}orphan\n${":::\n".repeat(60)}after`;
  expect(markdownToPenriaDoc(input).content.at(-1)?.content?.[0]?.text).toBe("after");
});

test("retries Shiki highlighter initialization after a transient failure", async () => {
  vi.resetModules();
  const actual = await vi.importActual<typeof import("shiki/core")>("shiki/core");
  const createHighlighterCore = vi
    .fn(actual.createHighlighterCore)
    .mockRejectedValueOnce(new Error("transient shiki failure"));
  vi.doMock("shiki/core", () => ({
    ...actual,
    createHighlighterCore,
  }));
  try {
    const { renderDocument: freshRenderDocument } = await import("./index");
    const sampleCode = doc({
      type: "codeBlock",
      attrs: { language: "ts" },
      content: [text("const x = 1;")],
    });
    await expect(freshRenderDocument(sampleCode)).rejects.toThrow("transient shiki failure");
    const { html } = await freshRenderDocument(sampleCode);
    expect(html).toContain("--shiki-");
    expect(createHighlighterCore).toHaveBeenCalledTimes(2);
  } finally {
    vi.doUnmock("shiki/core");
    vi.resetModules();
  }
});
