import { adminContent, contentResult } from "../../../http/content";

export default adminContent(async ({ pages }, _req, _user, id) =>
  contentResult("deleted", await pages.delete(id)),
);
