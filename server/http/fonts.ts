import { reuseFontSchema, setManualFontSchema, updateFontWeightsSchema } from "../../shared/schema";
import { FontError, MAX_FONT_UPLOAD_BYTES } from "../core";
import { jsonError, noStoreJson, parseJsonBody, withAdmin } from "./access";
import { getRuntimeIfReady } from "./runtime";

function mapFontError(error: unknown): Response {
  if (error instanceof FontError) {
    return jsonError(error.code, error.status, error.message, { currentFont: error.currentFont });
  }
  throw error;
}

async function readFontUpload(
  request: Request,
): Promise<{ ok: true; bytes: Uint8Array; fileName?: string } | { ok: false; response: Response }> {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  // Allow modest multipart boundary overhead above MAX_FONT_UPLOAD_BYTES.
  if (Number.isFinite(contentLength) && contentLength > MAX_FONT_UPLOAD_BYTES + 1024 * 1024) {
    return {
      ok: false,
      response: jsonError("file_too_large", 413, "Font file exceeds 32 MB limit"),
    };
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return {
        ok: false,
        response: jsonError("invalid_font", 400, "Invalid multipart upload"),
      };
    }
    const file = form.get("file");
    if (!(file instanceof File)) {
      return {
        ok: false,
        response: jsonError("invalid_font", 400, "Missing 'file' field in multipart upload"),
      };
    }
    if (file.size > MAX_FONT_UPLOAD_BYTES) {
      return {
        ok: false,
        response: jsonError("file_too_large", 413, "Font file exceeds 32 MB limit"),
      };
    }
    return {
      ok: true,
      bytes: new Uint8Array(await file.arrayBuffer()),
      fileName: file.name || undefined,
    };
  }

  const raw = new Uint8Array(await request.arrayBuffer());
  if (raw.byteLength > MAX_FONT_UPLOAD_BYTES) {
    return {
      ok: false,
      response: jsonError("file_too_large", 413, "Font file exceeds 32 MB limit"),
    };
  }
  const headerName = request.headers.get("x-font-filename")?.trim();
  return { ok: true, bytes: raw, fileName: headerName || undefined };
}

export function handleAdminUploadFont(request: Request, slot: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const upload = await readFontUpload(request);
    if (!upload.ok) return upload.response;
    const applyToBoth = new URL(request.url).searchParams.get("applyToBoth") === "1";
    try {
      return noStoreJson(
        {
          slot,
          ...(await runtime.fonts.upload(slot, upload.bytes, upload.fileName, { applyToBoth })),
        },
        201,
      );
    } catch (error) {
      return mapFontError(error);
    }
  });
}

export function handleAdminSetManualFont(request: Request, slot: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const body = await parseJsonBody(request, setManualFontSchema);
    if (!body.ok) return body.response;
    try {
      return noStoreJson({
        slot,
        ...(await runtime.fonts.setManual(slot, body.data)),
      });
    } catch (error) {
      return mapFontError(error);
    }
  });
}

export function handleAdminReuseFont(request: Request, slot: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const body = await parseJsonBody(request, reuseFontSchema);
    if (!body.ok) return body.response;
    try {
      return noStoreJson({
        slot,
        ...(await runtime.fonts.reuse(slot, body.data.sourceSlot, body.data.expectedBundleId)),
      });
    } catch (error) {
      return mapFontError(error);
    }
  });
}

export function handleAdminUpdateFontWeights(request: Request, slot: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const body = await parseJsonBody(request, updateFontWeightsSchema);
    if (!body.ok) return body.response;
    try {
      return noStoreJson({ slot, ...(await runtime.fonts.updateWeights(slot, body.data)) });
    } catch (error) {
      return mapFontError(error);
    }
  });
}

export function handleAdminDeleteFont(request: Request, slot: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    try {
      const expectedBundleId = new URL(request.url).searchParams.get("expectedBundleId");
      return noStoreJson({
        slot,
        ...(await runtime.fonts.remove(slot, expectedBundleId ?? undefined)),
      });
    } catch (error) {
      return mapFontError(error);
    }
  });
}

export async function handlePublicFontAsset(bundle: string, file: string): Promise<Response> {
  const runtime = await getRuntimeIfReady();
  if (!runtime) {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const asset = await runtime.fonts.readAsset(bundle, file);
  if (!asset) {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return new Response(Buffer.from(asset.bytes), {
    status: 200,
    headers: {
      "Content-Type": asset.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
