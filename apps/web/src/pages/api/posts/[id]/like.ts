import { endpoint } from "@/server/endpoint";
import { handleLike } from "@/server/posts";
import { checkSameOriginWriteCsrf } from "@/server/security";

export const PUT = endpoint(
  (request, params) => handleLike(request, params.id!),
  checkSameOriginWriteCsrf,
);

export const GET = endpoint((request, params) => handleLike(request, params.id!));
export const POST = PUT;
