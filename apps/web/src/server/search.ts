import { SearchUnavailableError } from "@penria/core";
import { jsonError } from "./access";
import { getRuntime } from "./runtime";

export async function handleSearchRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").slice(0, 200);
  const rawLimit = Number(url.searchParams.get("limit") ?? 20);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.floor(rawLimit))) : 20;
  try {
    const runtime = await getRuntime();
    const result = await runtime.posts.searchPublic(q, limit);
    return Response.json(result, {
      headers: { "Cache-Control": "public, max-age=0, must-revalidate" },
    });
  } catch (error) {
    if (error instanceof SearchUnavailableError) {
      return jsonError("search_unavailable", 503, error.message);
    }
    throw error;
  }
}
