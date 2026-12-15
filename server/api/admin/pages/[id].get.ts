import { adminContent, contentResult } from "../../../http/content";

export default adminContent(async ({ pages }, _req, _user, id) =>
  contentResult("page", await pages.getAdminById(id)),
);
