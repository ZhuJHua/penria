export interface SearchDocument {
  id: string;
  title: string;
  excerpt: string;
  contentText: string;
}

export type SearchStatus = "warming" | "ready" | "failed";

export interface SearchProvider {
  upsert(document: SearchDocument): Promise<void>;
  remove(id: string): Promise<void>;
  search(query: string, limit?: number): Promise<string[]>;
  reindexAll(
    documents: SearchDocument[] | (() => SearchDocument[] | Promise<SearchDocument[]>),
  ): Promise<void>;
  status(): SearchStatus;
  close?(): Promise<void>;
}
