import { momentQuerySchema } from "../../../shared/schema";
import { jsonError, noStoreJson } from "../../http/access";
import { adminContent } from "../../http/content";

export default adminContent(async ({ moments }, request) => {
  const parsed = momentQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return jsonError("validation_error", 422);
  return noStoreJson({ moments: await moments.listAdmin(parsed.data) });
});
