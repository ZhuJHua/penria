import { extractLocalMediaId } from "../../shared/editor/schema/ast";
import { renderRestrictedMarkdown } from "./comment";

function render(source: string, ids?: Set<string>, baseOrigin?: string) {
  return renderRestrictedMarkdown(source, (destination) => {
    const src = destination.replace(/\\([()])/g, "$1");
    const local = /^\/api\/media\/([a-zA-Z0-9_-]+)$/.exec(src);
    if (local) {
      ids?.add(local[1]!);
      return src;
    }
    if (!/^https:\/\/[^/\\]/i.test(src)) return null;
    const url = URL.parse(src);
    if (!url || url.username || url.password) return null;
    const mediaId = extractLocalMediaId(url.href, baseOrigin);
    if (mediaId) ids?.add(mediaId);
    return url.href;
  }).html;
}
export const renderMomentMarkdown = (source: string) => render(source);
export function extractMomentMediaIds(source: string, baseOrigin?: string) {
  const ids = new Set<string>();
  render(source, ids, baseOrigin);
  return ids;
}
