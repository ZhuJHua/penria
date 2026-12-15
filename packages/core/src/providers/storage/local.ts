import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import type { StorageProvider } from "./types";

export class LocalStorageProvider implements StorageProvider {
  readonly driver = "local";
  constructor(private readonly root: string) {}
  private async path(key: string, create = false) {
    const parts = key.split("/");
    if (
      parts.some(
        (part) =>
          !part || part === "." || part === ".." || /[\\:]/u.test(part) || part.includes("\0"),
      )
    )
      throw new Error("Invalid storage key");
    let parent = this.root;
    for (const part of parts.slice(0, -1)) {
      parent = join(parent, part);
      if (create) await mkdir(parent, { recursive: true });
      if (!(await lstat(parent)).isDirectory()) throw new Error("Invalid storage directory");
    }
    return join(parent, parts.at(-1)!);
  }
  async put(key: string, data: Buffer) {
    const path = await this.path(key, true);
    const temp = join(dirname(path), `.${randomUUID()}.tmp`);
    try {
      await writeFile(temp, data, { flag: "wx" });
      await rename(temp, path);
    } finally {
      await rm(temp, { force: true });
    }
  }
  async get(key: string) {
    const file = await open(await this.path(key), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      return await file.readFile();
    } finally {
      await file.close();
    }
  }
  async stat(key: string) {
    try {
      const info = await lstat(await this.path(key));
      return info.isFile() ? { size: info.size } : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  async openReadStream(key: string, range?: { start: number; end: number }) {
    const file = await open(await this.path(key), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const nodeStream = file.createReadStream(
        range ? { start: range.start, end: range.end, autoClose: true } : { autoClose: true },
      );
      return Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
    } catch (error) {
      await file.close();
      throw error;
    }
  }
  async exists(key: string) {
    try {
      return (await lstat(await this.path(key))).isFile();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  }
  async delete(key: string) {
    try {
      await rm(await this.path(key), { force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  getPublicUrl(mediaId: string) {
    return `/api/media/${encodeURIComponent(mediaId)}`;
  }
}
