import { safeReference, type TiptapDoc, type TiptapMark, type TiptapNode } from "@penria/schema";

const CONTAINER_NAMES = new Set(["details", "tabs", "tab", "columns", "column"]);
const CALLOUT_VARIANTS = new Set(["info", "tip", "warning", "danger"]);

function parseAttrs(raw: string): Record<string, string | true> {
  const attrs: Record<string, string | true> = {};
  let i = 0;
  const len = raw.length;
  while (i < len) {
    while (i < len && /\s/.test(raw[i]!)) i++;
    if (i >= len) break;
    const keyStart = i;
    while (i < len && /[a-zA-Z0-9_-]/.test(raw[i]!)) i++;
    const key = raw.slice(keyStart, i);
    if (!key) break;
    while (i < len && /\s/.test(raw[i]!)) i++;
    if (raw[i] !== "=") {
      attrs[key] = true;
      continue;
    }
    i++;
    while (i < len && /\s/.test(raw[i]!)) i++;
    if (raw[i] === '"') {
      i++;
      let val = "";
      while (i < len && raw[i] !== '"') {
        if (raw[i] === "\\" && i + 1 < len) {
          val += raw[i + 1]!;
          i += 2;
        } else {
          val += raw[i]!;
          i++;
        }
      }
      if (raw[i] === '"') i++;
      attrs[key] = val;
    } else {
      const valStart = i;
      while (i < len && !/\s/.test(raw[i]!)) i++;
      attrs[key] = raw.slice(valStart, i);
    }
  }
  return attrs;
}

function parseBracketLabel(source: string, start: number): { label: string; next: number } | null {
  if (source[start] !== "[") return null;
  let i = start + 1;
  let label = "";
  while (i < source.length) {
    const ch = source[i]!;
    if (ch === "\\" && i + 1 < source.length) {
      label += source[i + 1]!;
      i += 2;
      continue;
    }
    if (ch === "]") return { label, next: i + 1 };
    label += ch;
    i++;
  }
  return null;
}

function parseDirectiveOpen(line: string): {
  colons: number;
  name: string;
  label?: string;
  attrs: Record<string, string | true>;
} | null {
  const match = /^(:{2,})([a-zA-Z][a-zA-Z0-9-]*)/.exec(line);
  if (!match) return null;
  const colons = match[1]!.length;
  const name = match[2]!.toLowerCase();
  let pos = match[0].length;
  let label: string | undefined;

  if (line[pos] === "[") {
    const parsed = parseBracketLabel(line, pos);
    if (!parsed) return null;
    label = parsed.label;
    pos = parsed.next;
  }

  let attrs: Record<string, string | true> = {};
  if (line[pos] === "{") {
    const closeIdx = line.lastIndexOf("}");
    if (closeIdx <= pos) return null;
    attrs = parseAttrs(line.slice(pos + 1, closeIdx));
    pos = closeIdx + 1;
  }

  if (line.slice(pos).trim().length > 0) return null;
  return { colons, name, label, attrs };
}

function unescapeText(raw: string): string {
  return raw
    .replace(/\\([\\`*_~[\]|:])/g, "$1")
    .replaceAll("&lt;", "<")
    .replaceAll("&amp;", "&");
}

function parseInline(source: string): TiptapNode[] {
  const nodes: TiptapNode[] = [];
  const pushText = (text: string, marks?: TiptapMark[]) => {
    if (!text) return;
    nodes.push(marks?.length ? { type: "text", text, marks } : { type: "text", text });
  };

  let i = 0;
  let buf = "";
  const flush = () => {
    if (buf) {
      pushText(unescapeText(buf));
      buf = "";
    }
  };

  while (i < source.length) {
    if (source[i] === "\\" && i + 1 < source.length) {
      buf += source.slice(i, i + 2);
      i += 2;
      continue;
    }

    if (source[i] === "`") {
      let tickLen = 0;
      while (source[i + tickLen] === "`") tickLen++;
      const delim = "`".repeat(tickLen);
      const end = source.indexOf(delim, i + tickLen);
      if (end !== -1) {
        flush();
        let code = source.slice(i + tickLen, end);
        if (code.length >= 2 && code.startsWith(" ") && code.endsWith(" ")) {
          code = code.slice(1, -1);
        }
        pushText(code, [{ type: "code" }]);
        i = end + tickLen;
        continue;
      }
      buf += delim;
      i += tickLen;
      continue;
    }

    if (source[i] === "[") {
      const label = parseBracketLabel(source, i);
      if (label && source[label.next] === "(") {
        const closeParen = source.indexOf(")", label.next + 1);
        if (closeParen !== -1) {
          const href = source.slice(label.next + 1, closeParen).trim();
          if (safeReference.safeParse(href).success) {
            flush();
            pushText(unescapeText(label.label), [{ type: "link", attrs: { href } }]);
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    if (source.startsWith("<u>", i)) {
      const end = source.indexOf("</u>", i + 3);
      if (end !== -1) {
        flush();
        pushText(unescapeText(source.slice(i + 3, end)), [{ type: "underline" }]);
        i = end + 4;
        continue;
      }
    }

    const markSpec: [string, TiptapMark][] = [
      ["**", { type: "bold" }],
      ["~~", { type: "strike" }],
      ["==", { type: "highlight", attrs: { color: null } }],
      ["*", { type: "italic" }],
    ];
    let matchedMark = false;
    for (const [delim, mark] of markSpec) {
      if (source.startsWith(delim, i)) {
        const end = source.indexOf(delim, i + delim.length);
        if (end > i + delim.length) {
          flush();
          pushText(unescapeText(source.slice(i + delim.length, end)), [mark]);
          i = end + delim.length;
          matchedMark = true;
          break;
        }
      }
    }
    if (matchedMark) continue;

    buf += source[i]!;
    i++;
  }
  flush();
  return nodes;
}

function parseParagraphContent(lines: string[]): TiptapNode[] {
  const out: TiptapNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;
    const hardBreak = line.endsWith("  ");
    if (hardBreak) line = line.slice(0, -2);
    if (i === 0 && /^\\:{2,}/.test(line)) line = line.slice(1);
    out.push(...parseInline(line));
    if (i < lines.length - 1) {
      if (hardBreak) out.push({ type: "hardBreak" });
      else out.push({ type: "text", text: " " });
    }
  }
  return out;
}

function safeRef(value: string | true | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return safeReference.safeParse(trimmed).success ? trimmed : null;
}

function findDirectiveClose(lines: string[], startIndex: number, minColons: number): number {
  let codeFence: string | null = null;
  let depth = 0;
  for (let i = startIndex; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (codeFence) {
      if (trimmed.startsWith(codeFence) && trimmed.slice(codeFence.length).trim() === "") {
        codeFence = null;
      }
      continue;
    }
    const fenceMatch = /^(`{3,})/.exec(trimmed);
    if (fenceMatch) {
      codeFence = fenceMatch[1]!;
      continue;
    }
    const open = parseDirectiveOpen(trimmed);
    if (open && open.colons >= minColons && CONTAINER_NAMES.has(open.name)) {
      depth++;
      continue;
    }
    const closeMatch = /^(:{3,})\s*$/.exec(trimmed);
    if (closeMatch && closeMatch[1]!.length >= minColons) {
      if (depth === 0) return i;
      depth--;
    }
  }
  return -1;
}

const MAX_NESTING_DEPTH = 64;

function parseBlocks(lines: string[], context?: "tabs" | "columns", depth = 0): TiptapNode[] {
  if (depth > MAX_NESTING_DEPTH) {
    const text = lines.join("\n").trim();
    return text ? [{ type: "paragraph", content: [{ type: "text", text }] }] : [];
  }
  const nodes: TiptapNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block (directives inside are never parsed)
    const codeMatch = /^(`{3,})([^\s`]*)(?:\s+(.*))?$/.exec(trimmed);
    if (codeMatch) {
      const delim = codeMatch[1]!;
      const language = codeMatch[2]?.trim() || null;
      const meta = codeMatch[3] ?? "";
      const titleMatch = /title="((?:\\.|[^"\\])*)"/.exec(meta);
      const filename = titleMatch ? titleMatch[1]!.replace(/\\(.)/g, "$1") : null;
      const codeLines: string[] = [];
      i++;
      while (i < lines.length) {
        const cur = lines[i]!;
        if (cur.trim().startsWith(delim) && cur.trim().slice(delim.length).trim() === "") {
          i++;
          break;
        }
        codeLines.push(cur);
        i++;
      }
      const text = codeLines.join("\n");
      nodes.push({
        type: "codeBlock",
        attrs: { language, filename, highlightLines: null },
        ...(text ? { content: [{ type: "text", text }] } : {}),
      });
      continue;
    }

    // Directives (:: leaf and :::+ container)
    const directive = parseDirectiveOpen(trimmed);
    if (directive) {
      if (directive.colons === 2 && directive.name === "audio") {
        const src = safeRef(directive.attrs.src);
        if (src) {
          const title = typeof directive.attrs.title === "string" ? directive.attrs.title : null;
          const artist = typeof directive.attrs.artist === "string" ? directive.attrs.artist : null;
          const cover = safeRef(directive.attrs.cover);
          nodes.push({
            type: "audio",
            attrs: { src, name: title, mediaId: null, title, artist, cover },
          });
          i++;
          continue;
        }
      }

      if (directive.colons === 2 && directive.name === "video") {
        const src = safeRef(directive.attrs.src);
        if (src) {
          const poster = safeRef(directive.attrs.poster);
          const caption =
            typeof directive.attrs.caption === "string" ? directive.attrs.caption : null;
          const rawWidth =
            typeof directive.attrs.width === "string" ? Number(directive.attrs.width) : Number.NaN;
          const widthPercent =
            Number.isFinite(rawWidth) && rawWidth >= 25 && rawWidth <= 100 ? rawWidth : null;
          nodes.push({
            type: "video",
            attrs: { src, name: null, mediaId: null, widthPercent, poster, caption },
          });
          i++;
          continue;
        }
      }

      if (directive.colons >= 3 && CONTAINER_NAMES.has(directive.name)) {
        const closeIdx = findDirectiveClose(lines, i + 1, directive.colons);
        if (closeIdx !== -1) {
          const innerLines = lines.slice(i + 1, closeIdx);
          if (directive.name === "details") {
            const innerBlocks = parseBlocks(innerLines, undefined, depth + 1);
            const label = directive.label?.trim() ?? "";
            nodes.push({
              type: "details",
              attrs: { open: directive.attrs.open === true },
              content: [
                {
                  type: "detailsSummary",
                  ...(label ? { content: parseInline(label) } : {}),
                },
                {
                  type: "detailsContent",
                  content: innerBlocks.length > 0 ? innerBlocks : [{ type: "paragraph" }],
                },
              ],
            });
            i = closeIdx + 1;
            continue;
          }
          if (directive.name === "tabs") {
            const panels = parseBlocks(innerLines, "tabs", depth + 1).filter(
              (c) => c.type === "tabPanel",
            );
            if (panels.length > 0) {
              nodes.push({ type: "tabs", content: panels });
              i = closeIdx + 1;
              continue;
            }
          }
          if (directive.name === "tab" && context === "tabs") {
            const innerBlocks = parseBlocks(innerLines, undefined, depth + 1);
            nodes.push({
              type: "tabPanel",
              attrs: { label: directive.label?.trim() || "Tab" },
              content: innerBlocks.length > 0 ? innerBlocks : [{ type: "paragraph" }],
            });
            i = closeIdx + 1;
            continue;
          }
          if (directive.name === "columns") {
            const colsRaw = Number(directive.attrs.cols);
            const cols: 2 | 3 = colsRaw === 3 ? 3 : 2;
            const parsedCols = parseBlocks(innerLines, "columns", depth + 1).filter(
              (c) => c.type === "column",
            );
            if (parsedCols.length > 0) {
              const normalized = parsedCols.slice(0, cols);
              while (normalized.length < cols) {
                normalized.push({ type: "column", content: [{ type: "paragraph" }] });
              }
              nodes.push({ type: "columns", attrs: { cols }, content: normalized });
              i = closeIdx + 1;
              continue;
            }
          }
          if (directive.name === "column" && context === "columns") {
            const innerBlocks = parseBlocks(innerLines, undefined, depth + 1);
            nodes.push({
              type: "column",
              content: innerBlocks.length > 0 ? innerBlocks : [{ type: "paragraph" }],
            });
            i = closeIdx + 1;
            continue;
          }
        }
      }
    }

    // Heading
    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const content = parseInline(headingMatch[2]!.trim());
      nodes.push({
        type: "heading",
        attrs: { level },
        ...(content.length > 0 ? { content } : {}),
      });
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|___+|\*\*\*+)$/.test(trimmed)) {
      nodes.push({ type: "horizontalRule", attrs: { variant: "solid", label: null } });
      i++;
      continue;
    }

    // Standalone image
    const imgMatch = /^!\[((?:\\.|[^\]\\])*)\]\(([^)\s]+)\)$/.exec(trimmed);
    if (imgMatch && safeReference.safeParse(imgMatch[2]!).success) {
      const alt = unescapeText(imgMatch[1]!);
      nodes.push({
        type: "image",
        attrs: {
          src: imgMatch[2]!,
          name: alt || null,
          mediaId: null,
          alt: alt || null,
          widthPercent: null,
          caption: null,
          width: null,
          height: null,
        },
      });
      i++;
      continue;
    }

    // Blockquote / Callout
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith(">")) {
        quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ""));
        i++;
      }
      const calloutMatch = /^\[!([A-Z]+)\](?:\s+(.*))?$/.exec(quoteLines[0] ?? "");
      if (calloutMatch) {
        const rawVariant = calloutMatch[1]!.toLowerCase();
        const variant = (CALLOUT_VARIANTS.has(rawVariant) ? rawVariant : "info") as
          | "info"
          | "tip"
          | "warning"
          | "danger";
        const title = calloutMatch[2]?.trim() ? unescapeText(calloutMatch[2].trim()) : null;
        const inner = parseBlocks(quoteLines.slice(1), undefined, depth + 1);
        nodes.push({
          type: "callout",
          attrs: { variant, title },
          content: inner.length > 0 ? inner : [{ type: "paragraph" }],
        });
      } else {
        const inner = parseBlocks(quoteLines, undefined, depth + 1);
        nodes.push({
          type: "blockquote",
          content: inner.length > 0 ? inner : [{ type: "paragraph" }],
        });
      }
      continue;
    }

    // Task list / Bullet list / Ordered list
    if (/^[-*+]\s+\[[ xX]\]\s+/.test(trimmed)) {
      const items: TiptapNode[] = [];
      while (i < lines.length) {
        const m = /^[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(lines[i]!.trim());
        if (!m) break;
        const content = parseInline(m[2]!);
        items.push({
          type: "taskItem",
          attrs: { checked: m[1]!.toLowerCase() === "x" },
          content: [content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" }],
        });
        i++;
      }
      nodes.push({ type: "taskList", content: items });
      continue;
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      const items: TiptapNode[] = [];
      while (i < lines.length) {
        const m = /^[-*+]\s+(.*)$/.exec(lines[i]!.trim());
        if (!m || /^\[[ xX]\]\s+/.test(m[1]!)) break;
        const content = parseInline(m[1]!);
        items.push({
          type: "listItem",
          content: [content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" }],
        });
        i++;
      }
      nodes.push({ type: "bulletList", content: items });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: TiptapNode[] = [];
      const startMatch = /^(\d+)\.\s+/.exec(trimmed);
      const start = startMatch ? Number(startMatch[1]) : 1;
      while (i < lines.length) {
        const m = /^\d+\.\s+(.*)$/.exec(lines[i]!.trim());
        if (!m) break;
        const content = parseInline(m[1]!);
        items.push({
          type: "listItem",
          content: [content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" }],
        });
        i++;
      }
      nodes.push({
        type: "orderedList",
        ...(start !== 1 ? { attrs: { start } } : {}),
        content: items,
      });
      continue;
    }

    // Paragraph (collect until blank line or block starter)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i]!;
      const curTrim = cur.trim();
      if (!curTrim) break;
      if (
        paraLines.length > 0 &&
        (/^`{3,}/.test(curTrim) ||
          /^#{1,6}\s+/.test(curTrim) ||
          curTrim.startsWith(">") ||
          /^[-*+]\s+/.test(curTrim) ||
          /^\d+\.\s+/.test(curTrim) ||
          /^(?:---+|___+|\*\*\*+)$/.test(curTrim) ||
          parseDirectiveOpen(curTrim) !== null)
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    const content = parseParagraphContent(paraLines);
    nodes.push(content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" });
  }

  return nodes;
}

export function markdownToPenriaDoc(markdown: string): TiptapDoc {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const content = parseBlocks(normalized.split("\n"));
  return {
    type: "doc",
    attrs: { v: 3 },
    content: content.length > 0 ? content : [{ type: "paragraph" }],
  };
}
