import { adminContent, contentResult } from "../../../http/content";

export default adminContent(async ({ moments }, _req, _user, id) =>
  contentResult("deleted", await moments.delete(id)),
);
