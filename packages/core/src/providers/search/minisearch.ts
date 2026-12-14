import MiniSearch from "minisearch";
import type { SearchDocument, SearchProvider, SearchStatus } from "./types";

const segmenter = new Intl.Segmenter("zh-CN", { granularity: "word" });
const tokenize = (text: string) =>
  Array.from(segmenter.segment(text))
    .filter((word) => word.isWordLike)
    .map((word) => word.segment);
const makeIndex = () =>
  new MiniSearch<SearchDocument>({
    fields: ["title", "excerpt", "contentText"],
    tokenize,
    searchOptions: { boost: { title: 3 }, combineWith: "AND" },
  });

export class MiniSearchProvider implements SearchProvider {
  private index = makeIndex();
  private state: SearchStatus = "warming";

  async upsert(document: SearchDocument): Promise<void> {
    if (this.index.has(document.id)) this.index.discard(document.id);
    this.index.add(document);
  }

  async remove(id: string): Promise<void> {
    if (this.index.has(id)) this.index.discard(id);
  }

  async search(query: string, limit?: number): Promise<string[]> {
    const ids = this.index.search(query).map((hit) => hit.id as string);
    return limit !== undefined ? ids.slice(0, limit) : ids;
  }

  async reindexAll(
    documents: SearchDocument[] | (() => SearchDocument[] | Promise<SearchDocument[]>),
  ): Promise<void> {
    const index = makeIndex();
    try {
      const rows = typeof documents === "function" ? await documents() : documents;
      index.addAll(rows);
    } catch (error) {
      this.state = "failed";
      throw error;
    }
    this.index = index;
    this.state = "ready";
  }

  status(): SearchStatus {
    return this.state;
  }
}
