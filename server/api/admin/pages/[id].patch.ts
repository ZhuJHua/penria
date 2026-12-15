import { updatePageSchema } from "../../../../shared/schema";
import { parseJsonBody } from "../../../http/access";
import { adminContent, contentResult } from "../../../http/content";

export default adminContent(async ({ pages }, request, _user, id) => {
  const body = await parseJsonBody(request, updatePageSchema);
  if (!body.ok) return body.response;
  return contentResult("page", await pages.update(id, body.data));
});
