import { endpoint } from "@/server/endpoint";
import { handleAdminWithdrawPost } from "@/server/posts";
import { checkAdminWriteCsrf } from "@/server/security";

export const POST = endpoint(
  (request, params) => handleAdminWithdrawPost(request, params.id!),
  checkAdminWriteCsrf,
);
