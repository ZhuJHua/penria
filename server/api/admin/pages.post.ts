import { createPageSchema } from "../../../shared/schema";
import { parseJsonBody } from "../../http/access";
import { adminContent, contentResult } from "../../http/content";

export default adminContent(async ({ pages }, request, authorId) => {
  const body = await parseJsonBody(request, createPageSchema);
  if (!body.ok) return body.response;
  return contentResult("page", await pages.create(authorId, body.data), 201);
});
