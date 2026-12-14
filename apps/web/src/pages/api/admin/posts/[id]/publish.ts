import { endpoint } from "@/server/endpoint";
import { handleAdminPublishPost } from "@/server/posts";
import { checkAdminWriteCsrf } from "@/server/security";

export const POST = endpoint(
  (request, params) => handleAdminPublishPost(request, params.id!),
  checkAdminWriteCsrf,
);
