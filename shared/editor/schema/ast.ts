import type { TiptapDoc, TiptapNode } from "../../schema";
export type MediaNode = Extract<TiptapNode, { type: "image" | "video" | "audio" | "attachment" }>;
export function isMedia(node: TiptapNode): node is MediaNode {
  return (
    node.type === "image" ||
    node.type === "video" ||
    node.type === "audio" ||
    node.type === "attachment"
  );
}
export function walk(
  node: TiptapNode,
  visit: (node: TiptapNode, path: string) => void,
  path = "$",
): void {
  visit(node, path);
  for (const [i, child] of (node.content ?? []).entries())
    walk(child, visit, `${path}.content[${i}]`);
}
export function plainText(node: TiptapNode): string {
  if (node.type === "text") return node.text!;
  if (node.type === "hardBreak") return "\n";
  if (node.type === "image") return node.attrs.caption ?? "";
  if (node.type === "video") return node.attrs.caption ?? "";
  if (node.type === "audio") {
    return [node.attrs.title ?? node.attrs.name, node.attrs.artist].filter(Boolean).join(" ");
  }
  if (node.type === "attachment") return node.attrs.name ?? "";
  if (node.type === "horizontalRule")
    return node.attrs?.variant === "text" ? (node.attrs.label ?? "") : "";
  const body =
    node.content
      ?.map(plainText)
      .join(
        ["paragraph", "codeBlock", "heading", "detailsSummary"].includes(node.type) ? "" : "\n",
      ) ?? "";
  if (node.type === "callout" && node.attrs.title) return `${node.attrs.title}\n${body}`;
  if (node.type === "tabPanel" && node.attrs.label) return `${node.attrs.label}\n${body}`;
  return body;
}
const WORD_PATTERN =
  /\p{Script=Han}|[[\p{L}\p{N}]--\p{Script=Han}]+(?:['’][[\p{L}\p{N}]--\p{Script=Han}]+)*/gv;
export function countTextWords(text: string): number {
  return text.trim().match(WORD_PATTERN)?.length ?? 0;
}
export function extractLeadHeading(doc: TiptapDoc) {
  const first = doc.content[0];
  return first?.type === "heading" && first.attrs.level === 1 ? plainText(first).trim() : undefined;
}
const LOCAL_MEDIA_PATH = /^\/api\/media\/([^/?#]+)\/?$/;

function normalizeOrigin(origin?: string): string | null {
  if (!origin) return null;
  try {
    return new URL(origin).origin;
  } catch {
    return null;
  }
}

export function extractLocalMediaId(
  url: string | null | undefined,
  baseOrigin?: string,
): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith("//")) return null;
  let pathname: string | null = null;
  if (/^[a-z][a-z\d+.-]*:/i.test(trimmed)) {
    const trustedOrigin = normalizeOrigin(baseOrigin);
    if (!trustedOrigin) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.origin !== trustedOrigin) return null;
      pathname = parsed.pathname;
    } catch {
      return null;
    }
  } else {
    const syntheticOrigin = normalizeOrigin(baseOrigin) ?? "http://penria.local";
    try {
      const parsed = new URL(trimmed, `${syntheticOrigin}/posts/_`);
      if (parsed.origin !== syntheticOrigin) return null;
      pathname = parsed.pathname;
    } catch {
      return null;
    }
  }
  const match = LOCAL_MEDIA_PATH.exec(pathname);
  if (!match?.[1]) return null;
  try {
    const decoded = decodeURIComponent(match[1]);
    return !decoded || decoded === "." || decoded === ".." || decoded.includes("/")
      ? null
      : decoded;
  } catch {
    return match[1];
  }
}

export function extractReferencedMediaIds(doc: TiptapDoc, baseOrigin?: string): Set<string> {
  const ids = new Set<string>();
  const addUrl = (url: string | null | undefined) => {
    const id = extractLocalMediaId(url, baseOrigin);
    if (id) ids.add(id);
  };
  walk(doc, (node) => {
    if (isMedia(node)) {
      if (node.attrs.mediaId) ids.add(node.attrs.mediaId);
      addUrl(node.attrs.src);
      if (node.type === "video") addUrl(node.attrs.poster);
      if (node.type === "audio") addUrl(node.attrs.cover);
    }
    for (const mark of node.marks ?? []) {
      if (mark.type === "link") addUrl(mark.attrs.href);
    }
  });
  return ids;
}

const REQUIRED_BLOCK_CONTAINERS = new Set<TiptapNode["type"]>([
  "doc",
  "blockquote",
  "callout",
  "listItem",
  "taskItem",
  "tableCell",
  "tableHeader",
  "detailsContent",
  "tabPanel",
  "column",
]);

function isUnavailableLocalUrl(
  url: string | null | undefined,
  readyMediaIds: ReadonlySet<string>,
  baseOrigin?: string,
): boolean {
  const id = extractLocalMediaId(url, baseOrigin);
  return id !== null && !readyMediaIds.has(id);
}

export function pruneMissingMediaFromDoc(
  doc: TiptapDoc,
  readyMediaIds: ReadonlySet<string>,
  baseOrigin?: string,
): { doc: TiptapDoc; droppedCount: number } {
  let droppedCount = 0;

  function pruneNode(node: TiptapNode): TiptapNode | null {
    if (isMedia(node)) {
      if (
        (node.attrs.mediaId && !readyMediaIds.has(node.attrs.mediaId)) ||
        isUnavailableLocalUrl(node.attrs.src, readyMediaIds, baseOrigin)
      ) {
        droppedCount++;
        return null;
      }
      if (
        node.type === "video" &&
        isUnavailableLocalUrl(node.attrs.poster, readyMediaIds, baseOrigin)
      ) {
        droppedCount++;
        return { ...node, attrs: { ...node.attrs, poster: null } };
      }
      if (
        node.type === "audio" &&
        isUnavailableLocalUrl(node.attrs.cover, readyMediaIds, baseOrigin)
      ) {
        droppedCount++;
        return { ...node, attrs: { ...node.attrs, cover: null } };
      }
      return { ...node, attrs: { ...node.attrs } };
    }

    let nextMarks = node.marks;
    if (node.marks?.length) {
      const keptMarks = node.marks.filter((mark) => {
        if (
          mark.type === "link" &&
          isUnavailableLocalUrl(mark.attrs.href, readyMediaIds, baseOrigin)
        ) {
          droppedCount++;
          return false;
        }
        return true;
      });
      nextMarks = keptMarks.length ? keptMarks : undefined;
    }

    let nextContent = node.content;
    if (node.content !== undefined) {
      const keptChildren: TiptapNode[] = [];
      for (const child of node.content) {
        const pruned = pruneNode(child);
        if (pruned) keptChildren.push(pruned);
      }
      if (keptChildren.length === 0 && REQUIRED_BLOCK_CONTAINERS.has(node.type)) {
        keptChildren.push({ type: "paragraph" });
      }
      nextContent = keptChildren;
    }

    const cloned: TiptapNode = { ...node };
    if (nextMarks !== undefined) {
      cloned.marks = nextMarks;
    } else {
      delete cloned.marks;
    }
    if (nextContent !== undefined) {
      cloned.content = nextContent;
    }
    return cloned;
  }

  return { doc: pruneNode(doc) as TiptapDoc, droppedCount };
}
