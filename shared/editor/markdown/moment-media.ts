import { extractLocalMediaId } from "../schema/ast";

const LOCAL_MEDIA_EXACT = /^\/api\/media\/([a-zA-Z0-9_-]+)$/;
const INLINE_TOKEN_PATTERN =
  /`([^`\n]+)`|(!\[[^\]]*\]\()|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\*([^*\n]+)\*/g;

export function findMarkdownImageEnd(text: string, start: number): number {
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

export function resolveMomentImageSrc(
  destination: string,
): { src: string; localId?: string } | null {
  const src = destination.replace(/\\([()])/g, "$1");
  const local = LOCAL_MEDIA_EXACT.exec(src);
  if (local) return { src, localId: local[1]! };
  if (!/^https:\/\/[^/\\]/i.test(src)) return null;
  const url = URL.parse(src);
  if (!url || url.username || url.password) return null;
  return { src: url.href };
}

function stripBlockPrefix(line: string): string {
  if (/^\s*>\s?/.test(line)) return line.replace(/^\s*>\s?/, "");
  if (/^\s*[-*]\s+/.test(line)) return line.replace(/^\s*[-*]\s+/, "");
  if (/^\s*\d+\.\s+/.test(line)) return line.replace(/^\s*\d+\.\s+/, "");
  return line;
}

function collectInlineMediaIds(
  text: string,
  baseOrigin: string | undefined,
  ids: Set<string>,
): void {
  INLINE_TOKEN_PATTERN.lastIndex = 0;
  for (
    let match = INLINE_TOKEN_PATTERN.exec(text);
    match;
    match = INLINE_TOKEN_PATTERN.exec(text)
  ) {
    if (match[2] === undefined) continue;
    const end = findMarkdownImageEnd(text, INLINE_TOKEN_PATTERN.lastIndex);
    if (end < 0) continue;
    const destination = text.slice(INLINE_TOKEN_PATTERN.lastIndex, end);
    INLINE_TOKEN_PATTERN.lastIndex = end + 1;
    const resolved = resolveMomentImageSrc(destination);
    if (!resolved) continue;
    if (resolved.localId) {
      ids.add(resolved.localId);
    } else {
      const mediaId = extractLocalMediaId(resolved.src, baseOrigin);
      if (mediaId) ids.add(mediaId);
    }
  }
}

export function extractMomentMediaIds(source: string, baseOrigin?: string): Set<string> {
  const ids = new Set<string>();
  if (!source.includes("![")) return ids;

  const lines = source.replaceAll("\r\n", "\n").replaceAll("\r", "\n").trim().split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }

    if (/^```/.test(line.trim())) {
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i]!)) i++;
      if (i < lines.length) i++;
      continue;
    }

    const content = stripBlockPrefix(line);
    if (content.includes("![")) {
      collectInlineMediaIds(content, baseOrigin, ids);
    }
    i++;
  }

  return ids;
}
