import { updatePageSchema } from "@penria/schema";
import { parseJsonBody } from "@/server/access";
import { adminContent, contentResult } from "@/server/content";
export const GET = adminContent(async ({ pages }, _req, _user, id) =>
  contentResult("page", await pages.getAdminById(id)),
);
export const PATCH = adminContent(async ({ pages }, request, _user, id) => {
  const body = await parseJsonBody(request, updatePageSchema);
  if (!body.ok) return body.response;
  return contentResult("page", await pages.update(id, body.data));
});
export const DELETE = adminContent(async ({ pages }, _req, _user, id) =>
  contentResult("deleted", await pages.delete(id)),
);
