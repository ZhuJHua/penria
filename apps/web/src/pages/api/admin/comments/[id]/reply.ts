import { handleAdminReplyComment } from "@/server/comments";
import { endpoint } from "@/server/endpoint";
import { checkAdminWriteCsrf } from "@/server/security";

export const POST = endpoint(
  (request, params) => handleAdminReplyComment(request, params.id!),
  checkAdminWriteCsrf,
);
