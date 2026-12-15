import sanitizeHtml from "sanitize-html";

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

function safeHttpUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

const BARE_URL_PATTERN = /\bhttps?:\/\/[^\s<>()[\]"']+/gi;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;

function countBareUrls(plainSegment: string): number {
  let count = 0;
  for (const match of plainSegment.matchAll(BARE_URL_PATTERN)) {
    const candidate = match[0].replace(TRAILING_PUNCTUATION, "");
    if (safeHttpUrl(candidate)) count++;
  }
  return count;
}

// Shared inline formatter: records every rendered `<a>` and bare http(s) URL in one pass
// so link counting can never diverge from the rendered HTML.
type ImageResolver = (src: string) => string | null;
function imageEnd(text: string, start: number) {
  let depth = 1;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (/\s/.test(char!)) break;
    if (char === "\\" && (text[i + 1] === "(" || text[i + 1] === ")")) i++;
    else if (char === "(") depth++;
    else if (char === ")" && --depth === 0) return i;
  }
  return -1;
}

function formatInline(text: string, counter: { links: number; image?: ImageResolver }): string {
  const pattern =
    /`([^`\n]+)`|(!\[[^\]]*\]\()|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\*([^*\n]+)\*/g;
  let out = "";
  let cursor = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const plain = text.slice(cursor, match.index);
    counter.links += countBareUrls(plain);
    out += escapeHtml(plain);

    const [raw, code, imageSyntax, linkLabel, linkHref, bold, strike, italic] = match;
    if (code !== undefined) {
      out += `<code>${escapeHtml(code)}</code>`;
    } else if (imageSyntax !== undefined) {
      const end = imageEnd(text, pattern.lastIndex);
      if (end < 0) {
        out += escapeHtml(raw);
        cursor = pattern.lastIndex;
        continue;
      }
      const src = counter.image?.(text.slice(pattern.lastIndex, end));
      cursor = pattern.lastIndex = end + 1;
      out += src
        ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(imageSyntax.slice(2, -2))}" loading="lazy" />`
        : escapeHtml(text.slice(match.index, cursor));
      continue;
    } else if (linkLabel !== undefined && linkHref !== undefined) {
      const safe = safeHttpUrl(linkHref);
      if (safe) {
        counter.links++;
        out += `<a href="${escapeHtml(safe)}" rel="ugc nofollow noopener noreferrer" target="_blank">${escapeHtml(linkLabel)}</a>`;
      } else {
        out += escapeHtml(linkLabel);
      }
    } else if (bold !== undefined) {
      counter.links += countBareUrls(bold);
      out += `<strong>${escapeHtml(bold)}</strong>`;
    } else if (strike !== undefined) {
      counter.links += countBareUrls(strike);
      out += `<s>${escapeHtml(strike)}</s>`;
    } else if (italic !== undefined) {
      counter.links += countBareUrls(italic);
      out += `<em>${escapeHtml(italic)}</em>`;
    }
    cursor = match.index + raw.length;
  }
  const tail = text.slice(cursor);
  counter.links += countBareUrls(tail);
  return out + escapeHtml(tail);
}

const commentSanitizePolicy: sanitizeHtml.IOptions = {
  allowedTags: ["p", "br", "strong", "em", "s", "code", "pre", "blockquote", "ul", "ol", "li", "a"],
  allowedAttributes: { a: ["href", "rel", "target"] },
  allowedSchemes: ["http", "https"],
  allowProtocolRelative: false,
  transformTags: {
    a: (_tagName, attribs) => ({
      tagName: "a",
      attribs: {
        ...attribs,
        rel: "ugc nofollow noopener noreferrer",
        target: "_blank",
      },
    }),
  },
};

export function renderRestrictedMarkdown(
  source: string,
  image?: ImageResolver,
): { html: string; linkCount: number } {
  const lines = source.replaceAll("\r\n", "\n").replaceAll("\r", "\n").trim().split("\n");
  const blocks: string[] = [];
  const counter = { links: 0, image };
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }

    if (/^```/.test(line.trim())) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i]!)) {
        codeLines.push(lines[i]!);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i]!)) {
        quoteLines.push(lines[i]!.replace(/^\s*>\s?/, ""));
        i++;
      }
      blocks.push(
        `<blockquote><p>${quoteLines.map((l) => formatInline(l, counter)).join("<br />")}</p></blockquote>`,
      );
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i]!)) {
        items.push(`<li>${formatInline(lines[i]!.replace(/^\s*[-*]\s+/, ""), counter)}</li>`);
        i++;
      }
      blocks.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i]!)) {
        items.push(`<li>${formatInline(lines[i]!.replace(/^\s*\d+\.\s+/, ""), counter)}</li>`);
        i++;
      }
      blocks.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() !== "" &&
      !/^```/.test(lines[i]!.trim()) &&
      !/^\s*>\s?/.test(lines[i]!) &&
      !/^\s*[-*]\s+/.test(lines[i]!) &&
      !/^\s*\d+\.\s+/.test(lines[i]!)
    ) {
      paraLines.push(lines[i]!);
      i++;
    }
    blocks.push(`<p>${paraLines.map((l) => formatInline(l, counter)).join("<br />")}</p>`);
  }

  return {
    html: sanitizeHtml(
      blocks.join(""),
      image
        ? {
            ...commentSanitizePolicy,
            allowedTags: [...(commentSanitizePolicy.allowedTags as string[]), "img"],
            allowedAttributes: {
              ...commentSanitizePolicy.allowedAttributes,
              img: ["src", "alt", "loading"],
            },
            allowedSchemesByTag: { img: ["https"] },
          }
        : commentSanitizePolicy,
    ),
    linkCount: counter.links,
  };
}

export function renderCommentMarkdown(source: string): string {
  return renderRestrictedMarkdown(source).html;
}

export function countCommentLinks(source: string): number {
  return renderRestrictedMarkdown(source).linkCount;
}
