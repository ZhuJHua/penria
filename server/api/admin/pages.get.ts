import { noStoreJson } from "../../http/access";
import { adminContent } from "../../http/content";

export default adminContent(async ({ pages }) => {
  return noStoreJson({ pages: await pages.listAdmin() });
});
