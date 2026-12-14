import type { TiptapDoc } from "@penria/schema";
import { getSchema } from "@tiptap/core";
import {
  serializeAttrsToHTMLString as attributes,
  serializeChildrenToHTMLString as join,
  renderToHTMLString,
} from "@tiptap/static-renderer/pm/html-string";
import sanitizeHtml from "sanitize-html";
import {
  createCssVariablesTheme,
  createHighlighterCore,
  type HighlighterCore,
  type LanguageRegistration,
} from "shiki/dist/core.mjs";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { createPenriaSchemaExtensions, extractDiaryLinkIds, extractLeadHeading } from "../schema";
import { countTextWords, isMedia, plainText, walk } from "../schema/ast";

import { createMathRenderer } from "./math";

export { countCommentLinks, renderCommentMarkdown } from "./comment";
export { hasMermaidDiagram, hasRenderedMath } from "./math";
export { extractMomentMediaIds, renderMomentMarkdown } from "./moment";
export const RENDERER_VERSION = "v3";

interface RenderOptions {
  stripLeadingH1Title?: string;
  resolveDiaryLink?: (id: string) => string | null | undefined | Promise<string | null | undefined>;
  resolveMediaUrl?: (mediaId: string) => string | undefined;
}

const escapeHtml = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

type LanguageLoader = () => Promise<{ default: LanguageRegistration[] }>;

const languageLoaders = {
  javascript: () => import("shiki/langs/javascript.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  bash: () => import("shiki/langs/bash.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  diff: () => import("shiki/langs/diff.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  dart: () => import("shiki/langs/dart.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  go: () => import("shiki/langs/go.mjs"),
} as const satisfies Record<string, LanguageLoader>;

type CanonicalLanguage = keyof typeof languageLoaders;

const languageAliases: Readonly<Record<string, CanonicalLanguage>> = {
  javascript: "javascript",
  js: "javascript",
  jsx: "jsx",
  typescript: "typescript",
  ts: "typescript",
  tsx: "tsx",
  json: "json",
  bash: "bash",
  sh: "bash",
  shell: "bash",
  css: "css",
  html: "html",
  python: "python",
  sql: "sql",
  yaml: "yaml",
  toml: "toml",
  diff: "diff",
  markdown: "markdown",
  dart: "dart",
  rust: "rust",
  go: "go",
};

const shikiTheme = createCssVariablesTheme({
  name: "penria-css-vars",
  variablePrefix: "--shiki-",
  variableDefaults: {},
  fontStyle: true,
});

let highlighterPromise: Promise<HighlighterCore> | undefined;
const langLoads = new Map<CanonicalLanguage, Promise<void>>();

async function getHighlighterFor(lang: CanonicalLanguage): Promise<HighlighterCore> {
  highlighterPromise ??= createHighlighterCore({
    themes: [shikiTheme],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });
  const highlighter = await highlighterPromise;
  let load = langLoads.get(lang);
  if (!load) {
    load = languageLoaders[lang]()
      .then((mod) => highlighter.loadLanguage(mod.default))
      .catch((error) => {
        langLoads.delete(lang);
        throw error;
      });
    langLoads.set(lang, load);
  }
  await load;
  return highlighter;
}

const schemaExtensions = createPenriaSchemaExtensions();
const proseMirrorSchema = getSchema(schemaExtensions);

async function renderCode(
  displayMath: (source: string) => string,
  code: string,
  language?: string | null,
  filename?: string | null,
  lines: number[] = [],
) {
  const normalizedLang = language?.trim().toLowerCase() ?? "";
  if (["math", "latex", "katex"].includes(normalizedLang)) return displayMath(code);
  const canonicalLang = Object.hasOwn(languageAliases, normalizedLang)
    ? languageAliases[normalizedLang]
    : undefined;
  const lang = canonicalLang || normalizedLang === "mermaid" ? normalizedLang : undefined;
  const highlighted = new Set(lines);
  let body: string;
  if (canonicalLang && code.length <= 16_384) {
    const highlighter = await getHighlighterFor(canonicalLang);
    body = highlighter.codeToHtml(code, {
      lang: canonicalLang,
      theme: "penria-css-vars",
      transformers: [
        {
          line(node, line) {
            if (highlighted.has(line)) this.addClassToHast(node, "highlighted");
          },
        },
      ],
    });
  } else {
    body = `<pre><code>${escapeHtml(code)}</code></pre>`;
  }

  const label = filename || lang || "Code";
  const langTag = filename && lang ? `<span class="caps">${escapeHtml(lang)}</span>` : "";
  const langAttr = lang ? ` data-language="${escapeHtml(lang)}"` : "";
  return `<figure class="article-code" data-code-block${langAttr}><figcaption class="code-label mono"><span>${escapeHtml(label)}</span><div class="code-tools">${langTag}<button type="button" class="utility-control" data-copy-code>Copy</button></div></figcaption>${body}</figure>`;
}

const shikiVar = [/^var\(--shiki-[a-z-]+\)$/];
const shikiStyles = {
  color: shikiVar,
  "background-color": shikiVar,
  "font-style": [/^italic$/],
  "font-weight": [/^(?:bold|700)$/],
  "text-decoration": [/^underline$/],
};

const policy: sanitizeHtml.IOptions & { allowedEmptyAttributes: string[] } = {
  allowedEmptyAttributes: ["alt", "download"],
  allowedTags:
    "p br h1 h2 h3 h4 h5 h6 a strong em s u mark code pre span div aside header figure figcaption img video source audio hr button blockquote ul ol li input table thead tbody tr td th".split(
      " ",
    ),
  allowedAttributes: {
    a: [
      "href",
      "rel",
      "class",
      "data-diary-link",
      "data-media",
      "data-reader-anchor",
      "download",
      "aria-label",
    ],
    ...Object.fromEntries(
      ["h1", "h2", "h3", "h4", "h5", "h6"].map((h) => [h, ["id", "class", "tabindex"]]),
    ),
    span: ["style", "class", "data-diary-link"],
    div: ["class", "role", "data-variant", "tabindex"],
    aside: ["data-callout"],
    figure: ["class", "data-code-block", "data-language", "data-width-percent", "data-media"],
    figcaption: ["class"],
    img: ["class", "src", "alt", "width", "height", "loading", "decoding"],
    video: ["controls", "preload", "poster"],
    source: ["src"],
    audio: ["controls", "preload", "src"],
    hr: ["data-variant"],
    button: ["type", "class", "data-copy-code"],
    pre: ["class", "style", "tabindex"],
    code: ["class"],
    ol: ["start", "type"],
    ul: ["data-type"],
    li: ["data-type", "data-checked"],
    input: ["type", "disabled", "checked"],
    td: ["colspan", "rowspan", "style"],
    th: ["colspan", "rowspan", "style", "scope"],
    mark: ["data-color"],
  },
  allowedStyles: {
    pre: shikiStyles,
    span: shikiStyles,
    td: { "text-align": [/^(left|center|right)$/] },
    th: { "text-align": [/^(left|center|right)$/] },
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesAppliedToAttributes: ["href", "src", "poster"],
  allowProtocolRelative: false,
};

export async function renderDocument(input: TiptapDoc, options: RenderOptions = {}) {
  const doc = structuredClone(input);
  if (
    options.stripLeadingH1Title !== undefined &&
    extractLeadHeading(doc) === options.stripLeadingH1Title.trim()
  ) {
    doc.content.shift();
  }
  if (options.resolveMediaUrl) {
    walk(doc, (n) => {
      if (isMedia(n) && n.attrs.mediaId) {
        n.attrs.src = options.resolveMediaUrl!(n.attrs.mediaId) ?? n.attrs.src;
      }
    });
  }
  const links = new Map(
    await Promise.all(
      extractDiaryLinkIds(doc).map(
        async (id) => [id, await options.resolveDiaryLink?.(id)] as const,
      ),
    ),
  );
  const text = plainText(doc).trim();
  const math = createMathRenderer(doc);
  const content = proseMirrorSchema.nodeFromJSON(doc);
  const code = new Map<typeof content, string>();
  const blocks: (typeof content)[] = [];
  content.descendants((n) => {
    if (n.type.name === "codeBlock") blocks.push(n);
  });
  for (const n of blocks) {
    code.set(
      n,
      await renderCode(
        math.display,
        n.textContent,
        n.attrs.language,
        n.attrs.filename,
        n.attrs.highlightLines ?? [],
      ),
    );
  }

  const toc: { id: string; level: number; text: string }[] = [];
  const ids = new Map<string, number>();
  const html = renderToHTMLString({
    extensions: schemaExtensions,
    content,
    options: {
      nodeMapping: {
        diaryLink: ({
          node: {
            attrs: { id, label },
          },
        }) => {
          const slug = links.get(id);
          return slug
            ? `<a data-diary-link${attributes({ href: `/posts/${encodeURIComponent(slug)}` })}>${escapeHtml(label)}</a>`
            : `<span data-diary-link="unpublished">${escapeHtml(label)}</span>`;
        },
        codeBlock: ({ node }) => code.get(node)!,
        heading: ({ node, children }) => {
          const level = node.attrs.level;
          const body = join(children);
          if (level < 2 || level > 4) return `<h${level}>${body}</h${level}>`;
          const text = math.source(plainText(node.toJSON())).trim();
          const base =
            text
              .normalize("NFKC")
              .toLowerCase()
              .replace(/[^\p{L}\p{N}\p{M}]+/gu, "-")
              .replace(/^-|-$/g, "") || "section";
          let id = base;
          let suffix = ids.get(base) ?? 2;
          while (ids.has(id)) id = `${base}-${suffix++}`;
          ids.set(id, 2);
          ids.set(base, suffix);
          toc.push({ id, level, text });
          return `<h${level} id="${id}" class="article-heading" tabindex="-1">${body}<a class="heading-anchor anchor-link" href="#${id}" data-reader-anchor="${id}" aria-label="Permalink">#</a></h${level}>`;
        },
        image: ({ node }) => {
          const a = node.attrs;
          const widthAttr = a.widthPercent
            ? ` data-width-percent="${escapeHtml(String(a.widthPercent))}"`
            : "";
          const imgAttrs = attributes({
            class: "od-media",
            src: a.src,
            alt: a.alt ?? a.name ?? "",
            width: a.width,
            height: a.height,
            loading: "lazy",
            decoding: "async",
          });
          const caption = a.caption
            ? `<figcaption class="mono">${escapeHtml(a.caption)}</figcaption>`
            : "";
          return `<figure class="article-figure"${widthAttr}><img${imgAttrs} />${caption}</figure>`;
        },
        table: ({ node, children }) => {
          const rows = Array.isArray(children) ? children : children ? [children] : [];
          const firstRow = node.firstChild;
          const hasHeaderRow =
            firstRow !== null &&
            firstRow.childCount > 0 &&
            Array.from(
              { length: firstRow.childCount },
              (_, idx) => firstRow.child(idx).type.name,
            ).every((name) => name === "tableHeader");
          if (hasHeaderRow && rows.length > 0) {
            return `<div class="table-wrap article-table" tabindex="0"><table><thead>${join(rows[0])}</thead><tbody>${join(rows.slice(1))}</tbody></table></div>`;
          }
          return `<div class="table-wrap article-table" tabindex="0"><table><tbody>${join(children)}</tbody></table></div>`;
        },
        taskItem: ({ node, children }) =>
          `<li data-type="taskItem" data-checked="${node.attrs.checked ? "true" : "false"}"><input type="checkbox" disabled${node.attrs.checked ? " checked" : ""}><div>${join(children)}</div></li>`,
      },
    },
  });
  const wordCount = countTextWords(text);
  return {
    html: math.restore(sanitizeHtml(html, policy)),
    text,
    toc,
    wordCount,
    readingTimeMinutes: Math.max(1, Math.ceil(wordCount / 250)),
    rendererVersion: RENDERER_VERSION,
  };
}

const footerPolicy: sanitizeHtml.IOptions = {
  allowedTags: ["a", "span", "strong", "b", "em", "i", "small", "br", "img", "code"],
  allowedAttributes: {
    a: ["href", "title", "target", "rel"],
    img: ["src", "alt", "width", "height", "loading"],
    "*": ["aria-label"],
  },
  allowedSchemes: ["https", "http", "mailto"],
  allowedSchemesByTag: {
    img: ["https"],
  },
  allowProtocolRelative: false,
  transformTags: {
    a: (tagName, attribs) => {
      const next = { ...attribs };
      if (next.target === "_blank") {
        const tokens = new Set((next.rel ?? "").split(/\s+/).filter(Boolean));
        tokens.add("noopener");
        tokens.add("noreferrer");
        next.rel = [...tokens].join(" ");
      } else {
        delete next.target;
      }
      return { tagName, attribs: next };
    },
    img: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, loading: "lazy" },
    }),
  },
};

export function sanitizeFooterHtml(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return sanitizeHtml(trimmed, footerPolicy).trim();
}
