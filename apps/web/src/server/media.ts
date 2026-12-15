import { MediaConflictError, MediaUploadError } from "@penria/core";
import {
  authenticateMedia,
  authFailureResponse,
  jsonError,
  noStoreJson,
  withAdmin,
} from "./access";
import { unlockToken } from "./post-access";
import { getRuntime } from "./runtime";

const INLINE_SAFE_MIME =
  /^(?:image\/(?:webp|jpeg|png|gif|avif)|audio\/(?:mpeg|mp4|ogg|wav|webm|aac)|video\/(?:mp4|webm|ogg))$/i;

export async function readMedia(request: Request, id: string) {
  const runtime = await getRuntime();
  let media = await runtime.repositories.media.findById(id);
  if (media?.status !== "ready") {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  if (media.visibility === "private" && (await runtime.posts.reconcileScheduledIfDue())) {
    media = await runtime.repositories.media.findById(id);
    if (media?.status !== "ready") {
      return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
  }
  const inlineSafe = INLINE_SAFE_MIME.test(media.mimeType);
  const headers = new Headers({
    "Content-Type": inlineSafe ? media.mimeType : "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox; default-src 'none'",
  });
  if (media.visibility === "private") {
    const auth = await authenticateMedia(request, { media: ["write"] });
    if (!auth.ok && request.headers.has("authorization")) return authFailureResponse(auth);
    if (
      !auth.ok &&
      !(await runtime.postAccess.canReadMedia(id, (postId) => ({
        unlockToken: unlockToken(request, postId),
      })))
    )
      return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
    headers.set("Cache-Control", "private, no-store");
  } else {
    const etag = `"${media.sha256}"`;
    headers.set(
      "Cache-Control",
      "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
    );
    headers.set("ETag", etag);
    if (
      request.headers
        .get("if-none-match")
        ?.split(/\s*,\s*/)
        .some((tag) => tag === "*" || tag.replace(/^W\//, "") === etag)
    ) {
      return new Response(null, { status: 304, headers });
    }
  }
  if (!inlineSafe) {
    headers.set(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(media.originalName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
    );
  }
  const info = await runtime.storage.stat(media.storageKey);
  if (!info) {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const totalSize = info.size;
  headers.set("Accept-Ranges", "bytes");
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  const ifRange = request.headers.get("if-range");
  if (range && (range[1] || range[2]) && (!ifRange || ifRange === headers.get("etag"))) {
    const start = range[1] ? Number(range[1]) : Math.max(0, totalSize - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), totalSize - 1) : totalSize - 1;
    if (totalSize === 0 || start > end || start >= totalSize) {
      headers.set("Content-Range", `bytes */${totalSize}`);
      return new Response(null, { status: 416, headers });
    }
    headers.set("Content-Range", `bytes ${start}-${end}/${totalSize}`);
    headers.set("Content-Length", String(end - start + 1));
    if (request.method === "HEAD") {
      return new Response(null, { status: 206, headers });
    }
    const stream = await runtime.storage.openReadStream(media.storageKey, { start, end });
    return new Response(stream, { status: 206, headers });
  }
  headers.set("Content-Length", String(totalSize));
  if (request.method === "HEAD" || totalSize === 0) {
    return new Response(null, { status: 200, headers });
  }
  const stream = await runtime.storage.openReadStream(media.storageKey);
  return new Response(stream, { status: 200, headers });
}

function serializeMedia(
  item: {
    id: string;
    sha256: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    width: number | null;
    height: number | null;
    visibility: string;
    createdAt: Date;
  },
  url: string,
) {
  return {
    id: item.id,
    sha256: item.sha256,
    originalName: item.originalName,
    mimeType: item.mimeType,
    sizeBytes: item.sizeBytes,
    width: item.width,
    height: item.height,
    visibility: item.visibility,
    url,
    createdAt: item.createdAt.toISOString(),
  };
}

export function listMedia(request: Request) {
  return withAdmin(request, async ({ runtime }) =>
    noStoreJson({
      media: (await runtime.media.list()).map((item) => serializeMedia(item, item.url)),
    }),
  );
}

export async function uploadMedia(request: Request) {
  const runtime = await getRuntime();
  const auth = await authenticateMedia(request, { media: ["write"] });
  if (!auth.ok) return authFailureResponse(auth);
  const maxBytes = runtime.config.storage.maxUploadSizeMb * 1024 * 1024;
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return jsonError("file_required", 400);
  if (file.size > maxBytes) return jsonError("file_too_large", 413);
  try {
    const media = await runtime.media.upload({
      buffer: Buffer.from(await file.arrayBuffer()),
      originalName: file.name,
      mimeType: file.type || "application/octet-stream",
      uploadedBy: auth.userId,
    });
    return noStoreJson(serializeMedia(media, runtime.storage.getPublicUrl(media.id)), 201);
  } catch (error) {
    if (error instanceof MediaUploadError) {
      return jsonError(error.code, error.status);
    }
    throw error;
  }
}

export function deleteMedia(request: Request, id: string) {
  return withAdmin(request, async ({ runtime }) => {
    try {
      const deleted = await runtime.media.delete(id);
      if (!deleted) return jsonError("not_found", 404, "Media not found");
      return noStoreJson({ deleted: true });
    } catch (error) {
      if (error instanceof MediaConflictError) {
        return jsonError(error.code, error.status, error.message);
      }
      throw error;
    }
  });
}
