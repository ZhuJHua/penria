import { endpoint } from "@/server/endpoint";
import { checkAdminWriteCsrf } from "@/server/security";
import { handleAdminDeleteApiKey } from "@/server/settings";

export const DELETE = endpoint(
  (request, params) => handleAdminDeleteApiKey(request, params.id!),
  checkAdminWriteCsrf,
);
