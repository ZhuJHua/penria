import { createHash } from "node:crypto";
import sharp from "sharp";
import { ulid } from "ulid";
import type { PenriaConfig } from "../../../shared/schema";
import type { Media, Repositories } from "../db/repositories/types";
import { MediaConflictError, MediaUploadError } from "../errors";
import type { StorageProvider } from "../providers/storage/types";

export { MediaConflictError, MediaUploadError };

interface Upload {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  uploadedBy: string | null;
}

function isRasterImageBytes(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  // PNG, JPEG, GIF, WebP, or AVIF/HEIF container signature
  return (
    (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) ||
    (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ||
    (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) ||
    (buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP") ||
    (buf.subarray(4, 8).toString("ascii") === "ftyp" &&
      /^(avif|avis)$/.test(buf.subarray(8, 12).toString("ascii")))
  );
}

export class MediaService {
  constructor(
    private readonly repositories: Repositories,
    private readonly storage: StorageProvider,
    private readonly limits: Pick<PenriaConfig["storage"], "maxImagePixels" | "maxUploadSizeMb">,
    private readonly baseOrigin?: string,
  ) {}

  async upload({ buffer, originalName, mimeType, uploadedBy }: Upload): Promise<Media> {
    if (buffer.length > this.limits.maxUploadSizeMb * 1024 * 1024) {
      throw new MediaUploadError("file_too_large", 413, "Upload exceeds size limit");
    }
    const sha256 = createHash("sha256").update(buffer).digest("hex");
    const existing = await this.repositories.media.findBySha256(sha256);
    if (existing?.status === "ready") return existing;
    if (existing?.status === "deleting") {
      throw new MediaUploadError(
        "media_deleting",
        409,
        "Media is currently being deleted; retry shortly",
      );
    }

    let width: number | null = null;
    let height: number | null = null;
    const isRaster = isRasterImageBytes(buffer);
    const claimsRaster = /^image\/(jpeg|png|webp|avif|gif)$/i.test(mimeType);
    if (claimsRaster && !isRaster) {
      throw new MediaUploadError("invalid_image", 400, "Declared image MIME does not match bytes");
    }
    if (isRaster) {
      try {
        const image = sharp(buffer, { limitInputPixels: this.limits.maxImagePixels });
        const { data, info } = await image.rotate().webp().toBuffer({ resolveWithObject: true });
        buffer = data;
        width = info.width;
        height = info.height;
        mimeType = "image/webp";
      } catch (error) {
        throw new MediaUploadError(
          "invalid_image",
          400,
          error instanceof Error ? error.message : "Invalid image",
        );
      }
    }

    const id = ulid();
    const month = new Date().toISOString().slice(0, 7).replace("-", "/");
    const storageKey = `${month}/${id}.${isRaster ? "webp" : "bin"}`;
    await this.storage.put(storageKey, buffer);

    let claimed: Media;
    try {
      claimed = await this.repositories.media.claimPending({
        id,
        sha256,
        storageKey,
        storageDriver: this.storage.driver,
        originalName,
        mimeType,
        sizeBytes: buffer.length,
        width,
        height,
        uploadedBy,
      });
    } catch (error) {
      await this.storage.delete(storageKey);
      throw error;
    }

    if (claimed.id !== id) await this.storage.delete(storageKey);
    if (claimed.status === "ready") return claimed;
    if (claimed.status === "deleting") {
      throw new MediaUploadError(
        "media_deleting",
        409,
        "Media is currently being deleted; retry shortly",
      );
    }
    const ready = await this.repositories.media.markReady(claimed.id);
    if (ready) return ready;
    const latest = await this.repositories.media.findById(claimed.id);
    if (latest?.status === "ready") return latest;
    if (claimed.id === id) await this.storage.delete(storageKey);
    throw new MediaUploadError(
      "media_deleting",
      409,
      "Media is currently being deleted; retry shortly",
    );
  }

  async list() {
    const rows = await this.repositories.media.listReady();
    return rows.map((item) => ({
      ...item,
      url: this.storage.getPublicUrl(item.id),
    }));
  }

  async delete(id: string): Promise<boolean> {
    const target = await this.repositories.media.markDeletingIfUnusedAtomic(id, this.baseOrigin);
    if (!target) return false;
    await this.storage.delete(target.storageKey);
    await this.repositories.media.deleteById(target.id);
    return true;
  }
}
