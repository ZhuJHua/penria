import { createMomentSchema } from "../../../shared/schema";
import { parseJsonBody } from "../../http/access";
import { adminContent, contentResult } from "../../http/content";

export default adminContent(async ({ moments }, request, authorId) => {
  const body = await parseJsonBody(request, createMomentSchema);
  if (!body.ok) return body.response;
  return contentResult("moment", await moments.create(authorId, body.data), 201);
});
