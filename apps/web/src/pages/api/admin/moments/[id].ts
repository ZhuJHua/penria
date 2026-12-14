import { updateMomentSchema } from "@penria/schema";
import { parseJsonBody } from "@/server/access";
import { adminContent, contentResult } from "@/server/content";
export const PATCH = adminContent(async ({ moments }, request, _user, id) => {
  const body = await parseJsonBody(request, updateMomentSchema);
  if (!body.ok) return body.response;
  return contentResult("moment", await moments.update(id, body.data));
});
export const DELETE = adminContent(async ({ moments }, _req, _user, id) =>
  contentResult("deleted", await moments.delete(id)),
);
