import {
  extractMomentMediaIds,
  resolveMomentImageSrc,
} from "../../shared/editor/markdown/moment-media";
import { renderRestrictedMarkdown } from "./comment";

export { extractMomentMediaIds };

export function renderMomentMarkdown(source: string): string {
  return renderRestrictedMarkdown(
    source,
    (destination) => resolveMomentImageSrc(destination)?.src ?? null,
  ).html;
}
