import { endpoint } from "@/server/endpoint";
import { checkAdminWriteCsrf } from "@/server/security";
import { handleAdminDeleteCategory, handleAdminUpdateCategory } from "@/server/taxonomy";

export const PATCH = endpoint(
  (request, params) => handleAdminUpdateCategory(request, params.id!),
  checkAdminWriteCsrf,
);
export const DELETE = endpoint(
  (request, params) => handleAdminDeleteCategory(request, params.id!),
  checkAdminWriteCsrf,
);
