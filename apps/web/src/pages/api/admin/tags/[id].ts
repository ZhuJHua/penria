import { endpoint } from "@/server/endpoint";
import { checkAdminWriteCsrf } from "@/server/security";
import { handleAdminDeleteTag, handleAdminUpdateTag } from "@/server/taxonomy";

export const PATCH = endpoint(
  (request, params) => handleAdminUpdateTag(request, params.id!),
  checkAdminWriteCsrf,
);
export const DELETE = endpoint(
  (request, params) => handleAdminDeleteTag(request, params.id!),
  checkAdminWriteCsrf,
);
