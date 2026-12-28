import { publicSearchQuerySchema } from "../../shared/schema";
import { jsonError } from "./access";
import { getRuntime } from "./runtime";

export async function handleSearchRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const parsed = publicSearchQuerySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return jsonError("invalid_query", 400);
  const { q, limit } = parsed.data;
  const runtime = await getRuntime();
  const result = await runtime.posts.searchPublic(q, limit);
  return Response.json(result, {
    headers: { "Cache-Control": "public, max-age=0, must-revalidate" },
  });
}
