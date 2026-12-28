import { Duplex } from "node:stream";
import { constants, createBrotliCompress, createGzip } from "node:zlib";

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
export function compressResponse(request: Request, response: Response, pathname: string): Response {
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
  headers.append("Vary", "Accept-Encoding");

  const accepted = request.headers.get("accept-encoding") ?? "";
  const encoding = accepts(accepted, "br") ? "br" : accepts(accepted, "gzip") ? "gzip" : null;
  if (!encoding) return response;

  const encoder =
    encoding === "br"
      ? createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })
      : createGzip();
  headers.set("Content-Encoding", encoding);
  headers.delete("Content-Length");
  const transform = Duplex.toWeb(encoder) as ReadableWritablePair<Uint8Array, Uint8Array>;
  return new Response(body.pipeThrough(transform), response);
}
