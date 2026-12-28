import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

/** Bodies that already fit in one packet gain nothing from compression. */
const MIN_BYTES = 1024;

const compressibleType = /^(?:text\/html|application\/(?:json|xml|rss\+xml|atom\+xml))\b/;
// Token-bearing APIs stay uncompressed so response sizes cannot leak secrets (BREACH), and Nuxt reads
// its internal error document back as plain text.
const uncompressedPath = /^\/(?:api\/(?!public\/)|__nuxt_error)/i;

function accepts(header: string, encoding: string): boolean {
  return header.split(",").some((part) => {
    const [name, ...params] = part.split(";").map((item) => item.trim().toLowerCase());
    return name === encoding && !params.some((param) => /^q=0(?:\.0*)?$/.test(param));
  });
}

/** Compresses dynamic public documents; static assets are precompressed at build time. */
export async function compressResponse(
  request: Request,
  response: Response,
  pathname: string,
): Promise<Response> {
  // srvx swaps its headers object when `body` is first read, so take the body before the headers.
  const { body } = response;
  const { headers } = response;
  if (
    request.method !== "GET" ||
    !body ||
    headers.has("Content-Encoding") ||
    uncompressedPath.test(pathname) ||
    !compressibleType.test(headers.get("Content-Type") ?? "")
  ) {
    return response;
  }

  const raw = Buffer.from(await response.arrayBuffer());
  if (raw.byteLength < MIN_BYTES) return new Response(raw, response);
  headers.append("Vary", "Accept-Encoding");

  const accepted = request.headers.get("accept-encoding") ?? "";
  const encoding = accepts(accepted, "br") ? "br" : accepts(accepted, "gzip") ? "gzip" : null;
  if (!encoding) return new Response(raw, response);

  const encoded =
    encoding === "br"
      ? await brotliAsync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })
      : await gzipAsync(raw);
  headers.set("Content-Encoding", encoding);
  headers.set("Content-Length", String(encoded.byteLength));
  return new Response(encoded, response);
}
