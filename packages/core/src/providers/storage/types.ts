// Returning null selects metadata only. Selection and streaming share one open file.
export type ReadSelection = (size: number) => { start: number; end: number } | null;

export interface StorageProvider {
  readonly driver: "local" | "s3";
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  openRead(
    key: string,
    select?: ReadSelection,
  ): Promise<{ size: number; body: ReadableStream<Uint8Array> | null } | null>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  getPublicUrl(mediaId: string): string;
}
