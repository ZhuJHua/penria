import { createMomentSchema, momentQuerySchema } from "@penria/schema";
import { jsonError, noStoreJson, parseJsonBody } from "@/server/access";
import { adminContent, contentResult } from "@/server/content";
export const GET = adminContent(async ({ moments }, request) => {
  const parsed = momentQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return jsonError("validation_error", 422);
  return noStoreJson({ moments: await moments.listAdmin(parsed.data) });
});
export const POST = adminContent(async ({ moments }, request, authorId) => {
  const body = await parseJsonBody(request, createMomentSchema);
  if (!body.ok) return body.response;
  return contentResult("moment", await moments.create(authorId, body.data), 201);
});
