import { publicSearchQuerySchema } from "../../shared/schema";
import { SearchUnavailableError } from "../core";
import { jsonError } from "./access";
import { getRuntime } from "./runtime";

export async function handleSearchRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const parsed = publicSearchQuerySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return jsonError("invalid_query", 400);
  const { q, limit } = parsed.data;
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
