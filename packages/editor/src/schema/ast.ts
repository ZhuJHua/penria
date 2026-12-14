import type { TiptapDoc, TiptapNode } from "@penria/schema";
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
  if (node.type === "diaryLink") return node.attrs.label;
  if (node.type === "image") return node.attrs.caption ?? "";
  if (node.type === "attachment") return node.attrs.name ?? "";
  if (isMedia(node)) return "";
  if (node.type === "horizontalRule")
    return node.attrs?.variant === "text" ? (node.attrs.label ?? "") : "";
  const body =
    node.content
      ?.map(plainText)
      .join(["paragraph", "codeBlock", "heading"].includes(node.type) ? "" : "\n") ?? "";
  return node.type === "callout" && node.attrs.title ? `${node.attrs.title}\n${body}` : body;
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
export function extractDiaryLinkIds(doc: TiptapDoc) {
  const ids = new Set<string>();
  walk(doc, (n) => {
    if (n.type === "diaryLink") ids.add(n.attrs.id);
  });
  return [...ids];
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
    }
    for (const mark of node.marks ?? []) {
      if (mark.type === "link") addUrl(mark.attrs.href);
    }
  });
  return ids;
}

export function extractMediaIds(doc: TiptapDoc, baseOrigin?: string) {
  return [...extractReferencedMediaIds(doc, baseOrigin)];
}
export function rewriteMediaSources(input: TiptapDoc, mediaMap: Readonly<Record<string, string>>) {
  const doc = structuredClone(input),
    missing: { path: string; src: string }[] = [];
  walk(doc, (node, path) => {
    if (!isMedia(node)) return;
    const { src } = node.attrs;
    if (Object.hasOwn(mediaMap, src)) {
      const id = mediaMap[src]!;
      node.attrs.mediaId = id;
      node.attrs.src = `/api/media/${encodeURIComponent(id)}`;
    } else if (
      !/^https?:\/\//i.test(src) &&
      !(node.attrs.mediaId && src === `/api/media/${encodeURIComponent(node.attrs.mediaId)}`)
    )
      missing.push({ path, src });
  });
  return { doc, missing };
}
