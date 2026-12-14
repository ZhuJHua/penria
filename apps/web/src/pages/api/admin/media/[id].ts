import { endpoint } from "@/server/endpoint";
import { deleteMedia } from "@/server/media";
import { checkAdminWriteCsrf } from "@/server/security";

export const DELETE = endpoint(
  (request, params) => deleteMedia(request, params.id!),
  checkAdminWriteCsrf,
);
