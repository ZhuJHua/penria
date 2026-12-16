import { extractLeadHeading, plainText } from "../../../shared/editor/schema";
import type { TiptapDoc } from "../../../shared/schema";
import { RENDERER_VERSION, renderDocument } from "../../renderer";
import { countWords } from "../db/repositories/helpers";
import type { RenderedPostPayload } from "../db/repositories/types";
import type { StorageProvider } from "../providers/storage/types";

export const EMPTY_TIPTAP_DOC: TiptapDoc = {
  type: "doc",
  attrs: { v: 3 },
  content: [{ type: "paragraph" }],
};

export type DocumentRenderResult = Awaited<ReturnType<typeof renderDocument>>;

export interface DocumentRenderer {
  renderPreview(contentJson: TiptapDoc, title?: string): Promise<DocumentRenderResult>;
}

export interface OutdatedDocumentRow {
  id: string;
  version: number;
  title: string;
  contentJson: TiptapDoc;
}

export interface OutdatedDocumentRepository {
  listOutdated(
    rendererVersion: string,
    limit: number,
    after?: string,
  ): Promise<readonly OutdatedDocumentRow[]>;
  storeRender(id: string, version: number, rendered: RenderedPostPayload): Promise<boolean>;
}

export function resolveDocumentTitle(title: string, contentJson: TiptapDoc): string {
  return title.trim() || extractLeadHeading(contentJson) || "";
}

export function measureDocument(contentJson: TiptapDoc): {
  wordCount: number;
  readingTimeMinutes: number;
} {
  return countWords(plainText(contentJson));
}

export function renderDocumentForStorage(
  doc: TiptapDoc,
  title: string,
  storage: Pick<StorageProvider, "getPublicUrl">,
): Promise<DocumentRenderResult> {
  return renderDocument(doc, {
    stripLeadingH1Title: title,
    resolveMediaUrl: (mediaId) => storage.getPublicUrl(mediaId),
  });
}

export function createDocumentRenderer(
  storage: Pick<StorageProvider, "getPublicUrl">,
): DocumentRenderer {
  return {
    renderPreview: (contentJson, title = "") =>
      renderDocumentForStorage(contentJson, title, storage),
  };
}

export async function rerenderOutdatedRepoDocuments(
  repos: readonly OutdatedDocumentRepository[],
  storage: Pick<StorageProvider, "getPublicUrl">,
  batchSize = 25,
): Promise<number> {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) {
    throw new RangeError("Expected a positive batch size");
  }
  let count = 0;
  for (const repo of repos) {
    let after: string | undefined;
    for (;;) {
      const rows = await repo.listOutdated(RENDERER_VERSION, batchSize, after);
      for (const row of rows) {
        const rendered = await renderDocumentForStorage(row.contentJson, row.title, storage);
        if (await repo.storeRender(row.id, row.version, rendered)) count++;
      }
      if (rows.length < batchSize) break;
      after = rows.at(-1)!.id;
    }
  }
  return count;
}
