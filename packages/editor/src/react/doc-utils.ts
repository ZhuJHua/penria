import {
  ruleVariants,
  safeReference,
  type TiptapDoc,
  type TiptapMark,
  type TiptapNode,
} from "@penria/schema";
import { countTextWords, plainText } from "../schema";
import { CALLOUT_VARIANTS } from "./languages";

export const EMPTY_PENRIA_DOC: TiptapDoc = {
  type: "doc",
  attrs: { v: 3 },
  content: [{ type: "paragraph" }],
};

const VALID_CALLOUTS = new Set<string>(CALLOUT_VARIANTS);
const VALID_RULE_VARIANTS = new Set<string>(ruleVariants);
const VALID_HIGHLIGHT_COLORS = new Set(["yellow", "green", "blue", "pink", "purple", "orange"]);
const VALID_ORDER_TYPES = new Set(["1", "a", "A", "i", "I"]);
const VALID_CELL_ALIGN = new Set(["left", "right", "center"]);

function normalizeMarks(rawMarks: unknown): TiptapMark[] | undefined {
  if (!Array.isArray(rawMarks) || rawMarks.length === 0) return undefined;
  const result: TiptapMark[] = [];
  const seen = new Set<string>();

  for (const item of rawMarks) {
    if (!item || typeof item !== "object") continue;
    const raw = item as { type?: unknown; attrs?: Record<string, unknown> };
    if (typeof raw.type !== "string" || seen.has(raw.type)) continue;

    if (raw.type === "code") {
      // Schema invariant: `code` mark cannot be combined with any other mark.
      return [{ type: "code" }];
    }
    if (raw.type === "link") {
      const href = typeof raw.attrs?.href === "string" ? raw.attrs.href.trim() : "";
      if (!href || !safeReference.safeParse(href).success) continue;
      seen.add("link");
      result.push({ type: "link", attrs: { href } });
      continue;
    }
    if (raw.type === "highlight") {
      const color = raw.attrs?.color;
      const validColor =
        typeof color === "string" &&
        (VALID_HIGHLIGHT_COLORS.has(color) || /^#[\da-f]{6}$/i.test(color))
          ? color
          : null;
      seen.add("highlight");
      result.push({
        type: "highlight",
        attrs: { color: validColor as "yellow" | null },
      });
      continue;
    }
    if (
      raw.type === "bold" ||
      raw.type === "italic" ||
      raw.type === "strike" ||
      raw.type === "underline"
    ) {
      seen.add(raw.type);
      result.push({ type: raw.type });
    }
  }

  return result.length > 0 ? result : undefined;
}

function normalizeCellAttrs(attrs: Record<string, unknown> | undefined) {
  const out: Record<string, unknown> = {};
  if (typeof attrs?.colspan === "number" && Number.isInteger(attrs.colspan) && attrs.colspan > 0) {
    out.colspan = attrs.colspan;
  }
  if (typeof attrs?.rowspan === "number" && Number.isInteger(attrs.rowspan) && attrs.rowspan > 0) {
    out.rowspan = attrs.rowspan;
  }
  if (Array.isArray(attrs?.colwidth)) {
    const widths = attrs.colwidth.filter(
      (n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0,
    );
    out.colwidth = widths.length > 0 ? widths : null;
  }
  if (typeof attrs?.align === "string" && VALID_CELL_ALIGN.has(attrs.align)) {
    out.align = attrs.align;
  }
  return out;
}

function normalizeNode(raw: unknown): TiptapNode | null {
  if (!raw || typeof raw !== "object") return null;
  const node = raw as {
    type?: unknown;
    attrs?: Record<string, unknown>;
    text?: unknown;
    marks?: unknown;
    content?: unknown[];
  };
  if (typeof node.type !== "string") return null;

  if (node.type === "text") {
    if (typeof node.text !== "string" || node.text.length === 0) return null;
    const marks = normalizeMarks(node.marks);
    return marks ? { type: "text", text: node.text, marks } : { type: "text", text: node.text };
  }

  const children = Array.isArray(node.content)
    ? node.content.map(normalizeNode).filter((child): child is TiptapNode => child !== null)
    : undefined;

  const ensureBlockChildren = (items: TiptapNode[] | undefined, requireFirstParagraph = false) => {
    const list = items && items.length > 0 ? [...items] : [{ type: "paragraph" as const }];
    if (requireFirstParagraph && list[0]?.type !== "paragraph") {
      list.unshift({ type: "paragraph" });
    }
    return list;
  };

  switch (node.type) {
    case "paragraph":
      return children && children.length > 0
        ? { type: "paragraph", content: children }
        : { type: "paragraph" };
    case "hardBreak":
      return { type: "hardBreak" };
    case "heading": {
      const rawLevel = Number(node.attrs?.level ?? 2);
      const level = Number.isInteger(rawLevel) ? Math.min(6, Math.max(1, rawLevel)) : 2;
      return children && children.length > 0
        ? { type: "heading", attrs: { level }, content: children }
        : { type: "heading", attrs: { level } };
    }
    case "bulletList": {
      const list = children?.filter((c) => c.type === "listItem");
      if (!list?.length) return null;
      return { type: "bulletList", content: list };
    }
    case "orderedList": {
      const list = children?.filter((c) => c.type === "listItem");
      if (!list?.length) return null;
      const attrs: { start?: number; type?: "1" | "a" | "A" | "i" | "I" | null } = {};
      if (typeof node.attrs?.start === "number" && Number.isInteger(node.attrs.start)) {
        attrs.start = node.attrs.start;
      }
      if (typeof node.attrs?.type === "string" && VALID_ORDER_TYPES.has(node.attrs.type)) {
        attrs.type = node.attrs.type as "1" | "a" | "A" | "i" | "I";
      }
      return Object.keys(attrs).length > 0
        ? { type: "orderedList", attrs, content: list }
        : { type: "orderedList", content: list };
    }
    case "listItem":
      return { type: "listItem", content: ensureBlockChildren(children, true) };
    case "taskList": {
      const list = children?.filter((c) => c.type === "taskItem");
      if (!list?.length) return null;
      return { type: "taskList", content: list };
    }
    case "taskItem":
      return {
        type: "taskItem",
        attrs: { checked: Boolean(node.attrs?.checked) },
        content: ensureBlockChildren(children, true),
      };
    case "blockquote":
      return { type: "blockquote", content: ensureBlockChildren(children) };
    case "callout": {
      const rawVariant = String(node.attrs?.variant ?? "info").toLowerCase();
      const variant = (VALID_CALLOUTS.has(rawVariant) ? rawVariant : "info") as
        | "info"
        | "tip"
        | "warning"
        | "danger";
      const title = typeof node.attrs?.title === "string" ? node.attrs.title : null;
      return {
        type: "callout",
        attrs: { variant, title },
        content: ensureBlockChildren(children),
      };
    }
    case "codeBlock": {
      const textChildren = children
        ?.filter((c): c is Extract<TiptapNode, { type: "text" }> => c.type === "text")
        .map((c) => ({ type: "text" as const, text: c.text ?? "" }))
        .filter((c) => c.text.length > 0);
      const highlightLines = Array.isArray(node.attrs?.highlightLines)
        ? node.attrs.highlightLines.filter(
            (n): n is number => typeof n === "number" && Number.isInteger(n) && n > 0,
          )
        : null;
      const attrs = {
        language:
          typeof node.attrs?.language === "string" && node.attrs.language.trim()
            ? node.attrs.language.trim()
            : null,
        filename: typeof node.attrs?.filename === "string" ? node.attrs.filename : null,
        highlightLines: highlightLines?.length ? highlightLines : null,
      };
      return textChildren?.length
        ? { type: "codeBlock", attrs, content: textChildren }
        : { type: "codeBlock", attrs };
    }
    case "horizontalRule": {
      const rawVariant = String(node.attrs?.variant ?? "solid");
      const variant = (VALID_RULE_VARIANTS.has(rawVariant) ? rawVariant : "solid") as
        | "solid"
        | "dashed"
        | "dotted"
        | "double"
        | "wavy"
        | "text";
      const label = typeof node.attrs?.label === "string" ? node.attrs.label : null;
      return { type: "horizontalRule", attrs: { variant, label } };
    }
    case "table": {
      const rows = children?.filter((c) => c.type === "tableRow");
      if (!rows?.length) return null;
      return { type: "table", content: rows };
    }
    case "tableRow": {
      const cells = children?.filter((c) => c.type === "tableCell" || c.type === "tableHeader");
      return cells?.length ? { type: "tableRow", content: cells } : { type: "tableRow" };
    }
    case "tableCell":
      return {
        type: "tableCell",
        attrs: normalizeCellAttrs(node.attrs),
        content: ensureBlockChildren(children),
      };
    case "tableHeader":
      return {
        type: "tableHeader",
        attrs: normalizeCellAttrs(node.attrs),
        content: ensureBlockChildren(children),
      };
    case "image": {
      const src = typeof node.attrs?.src === "string" ? node.attrs.src.trim() : "";
      if (!src || !safeReference.safeParse(src).success) return null;
      const attrs: Extract<TiptapNode, { type: "image" }>["attrs"] = {
        src,
        name: typeof node.attrs?.name === "string" ? node.attrs.name : null,
        mediaId:
          typeof node.attrs?.mediaId === "string" && node.attrs.mediaId.length > 0
            ? node.attrs.mediaId
            : null,
        alt: typeof node.attrs?.alt === "string" ? node.attrs.alt : null,
        caption: typeof node.attrs?.caption === "string" ? node.attrs.caption : null,
        widthPercent:
          typeof node.attrs?.widthPercent === "number" &&
          node.attrs.widthPercent >= 25 &&
          node.attrs.widthPercent <= 100
            ? node.attrs.widthPercent
            : null,
        width:
          typeof node.attrs?.width === "number" &&
          Number.isInteger(node.attrs.width) &&
          node.attrs.width > 0
            ? node.attrs.width
            : null,
        height:
          typeof node.attrs?.height === "number" &&
          Number.isInteger(node.attrs.height) &&
          node.attrs.height > 0
            ? node.attrs.height
            : null,
      };
      return { type: "image", attrs };
    }
    case "video": {
      const src = typeof node.attrs?.src === "string" ? node.attrs.src.trim() : "";
      if (!src || !safeReference.safeParse(src).success) return null;
      const poster = typeof node.attrs?.poster === "string" ? node.attrs.poster.trim() : "";
      return {
        type: "video",
        attrs: {
          src,
          name: typeof node.attrs?.name === "string" ? node.attrs.name : null,
          mediaId:
            typeof node.attrs?.mediaId === "string" && node.attrs.mediaId.length > 0
              ? node.attrs.mediaId
              : null,
          widthPercent:
            typeof node.attrs?.widthPercent === "number" &&
            node.attrs.widthPercent >= 25 &&
            node.attrs.widthPercent <= 100
              ? node.attrs.widthPercent
              : null,
          poster: poster && safeReference.safeParse(poster).success ? poster : null,
          caption: typeof node.attrs?.caption === "string" ? node.attrs.caption : null,
        },
      };
    }
    case "audio": {
      const src = typeof node.attrs?.src === "string" ? node.attrs.src.trim() : "";
      if (!src || !safeReference.safeParse(src).success) return null;
      const cover = typeof node.attrs?.cover === "string" ? node.attrs.cover.trim() : "";
      return {
        type: "audio",
        attrs: {
          src,
          name: typeof node.attrs?.name === "string" ? node.attrs.name : null,
          mediaId:
            typeof node.attrs?.mediaId === "string" && node.attrs.mediaId.length > 0
              ? node.attrs.mediaId
              : null,
          title: typeof node.attrs?.title === "string" ? node.attrs.title : null,
          artist: typeof node.attrs?.artist === "string" ? node.attrs.artist : null,
          cover: cover && safeReference.safeParse(cover).success ? cover : null,
        },
      };
    }
    case "details": {
      const summary = children?.find((c) => c.type === "detailsSummary") ?? {
        type: "detailsSummary" as const,
      };
      const content = children?.find((c) => c.type === "detailsContent") ?? {
        type: "detailsContent" as const,
        content: [{ type: "paragraph" as const }],
      };
      return {
        type: "details",
        attrs: { open: Boolean(node.attrs?.open) },
        content: [summary, content],
      };
    }
    case "detailsSummary":
      return children && children.length > 0
        ? { type: "detailsSummary", content: children }
        : { type: "detailsSummary" };
    case "detailsContent":
      return { type: "detailsContent", content: ensureBlockChildren(children) };
    case "tabs": {
      const panels = children?.filter((c) => c.type === "tabPanel");
      if (!panels?.length) return null;
      return { type: "tabs", content: panels };
    }
    case "tabPanel": {
      const label =
        typeof node.attrs?.label === "string" && node.attrs.label.trim()
          ? node.attrs.label.trim()
          : "Tab";
      return { type: "tabPanel", attrs: { label }, content: ensureBlockChildren(children) };
    }
    case "columns": {
      const cols: 2 | 3 = node.attrs?.cols === 3 ? 3 : 2;
      const rawCols = children?.filter((c) => c.type === "column") ?? [];
      if (!rawCols.length) return null;
      const normalized = rawCols
        .slice(0, cols)
        .map((c) => ({ ...c, content: [...(c.content ?? [])] }));
      if (rawCols.length > cols) {
        const last = normalized[cols - 1]!;
        for (const extra of rawCols.slice(cols)) {
          last.content.push(...(extra.content ?? []));
        }
      }
      while (normalized.length < cols) {
        normalized.push({ type: "column", content: [{ type: "paragraph" }] });
      }
      return { type: "columns", attrs: { cols }, content: normalized };
    }
    case "column":
      return { type: "column", content: ensureBlockChildren(children) };
    case "attachment":
    case "diaryLink": {
      return raw as TiptapNode;
    }
    default:
      return null;
  }
}

export function normalizePenriaDoc(raw: unknown): TiptapDoc {
  if (!raw || typeof raw !== "object") return structuredClone(EMPTY_PENRIA_DOC);
  const input = raw as { content?: unknown[] };
  const content = Array.isArray(input.content)
    ? input.content.map(normalizeNode).filter((n): n is TiptapNode => n !== null)
    : [];
  return {
    type: "doc",
    attrs: { v: 3 },
    content: content.length > 0 ? content : [{ type: "paragraph" }],
  };
}

export function countDocWords(doc: TiptapDoc): { wordCount: number; readingTimeMinutes: number } {
  const wordCount = countTextWords(plainText(doc));
  return {
    wordCount,
    readingTimeMinutes: wordCount > 0 ? Math.max(1, Math.ceil(wordCount / 250)) : 0,
  };
}
