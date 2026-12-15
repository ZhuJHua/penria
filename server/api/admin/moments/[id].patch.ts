import { updateMomentSchema } from "../../../../shared/schema";
import { parseJsonBody } from "../../../http/access";
import { adminContent, contentResult } from "../../../http/content";

export default adminContent(async ({ moments }, request, _user, id) => {
  const body = await parseJsonBody(request, updateMomentSchema);
  if (!body.ok) return body.response;
  return contentResult("moment", await moments.update(id, body.data));
});
