import { createPageSchema } from "@penria/schema";
import { noStoreJson, parseJsonBody } from "@/server/access";
import { adminContent, contentResult } from "@/server/content";
export const GET = adminContent(async ({ pages }) => {
  return noStoreJson({ pages: await pages.listAdmin() });
});
export const POST = adminContent(async ({ pages }, request, authorId) => {
  const body = await parseJsonBody(request, createPageSchema);
  if (!body.ok) return body.response;
  return contentResult("page", await pages.create(authorId, body.data), 201);
});
