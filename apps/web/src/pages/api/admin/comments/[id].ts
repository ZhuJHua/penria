import { handleAdminModerateComment } from "@/server/comments";
import { endpoint } from "@/server/endpoint";
import { checkAdminWriteCsrf } from "@/server/security";

export const PATCH = endpoint(
  (request, params) => handleAdminModerateComment(request, params.id!),
  checkAdminWriteCsrf,
);
