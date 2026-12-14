import { endpoint } from "@/server/endpoint";
import { handleAdminDiscardDraft } from "@/server/posts";
import { checkAdminWriteCsrf } from "@/server/security";

export const POST = endpoint(
  (request, params) => handleAdminDiscardDraft(request, params.id!),
  checkAdminWriteCsrf,
);
