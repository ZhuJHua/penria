export interface StorageProvider {
  readonly driver: "local" | "s3";
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  stat(key: string): Promise<{ size: number } | null>;
  openReadStream(
    key: string,
    range?: { start: number; end: number },
  ): Promise<ReadableStream<Uint8Array>>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  getPublicUrl(mediaId: string): string;
}
