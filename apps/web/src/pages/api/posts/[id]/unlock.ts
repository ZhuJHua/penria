import { endpoint } from "@/server/endpoint";
import { handleUnlock } from "@/server/post-access";
import { checkSameOriginWriteCsrf } from "@/server/security";
export const POST = endpoint(
  (request, params) => handleUnlock(request, params.id!),
  checkSameOriginWriteCsrf,
);
