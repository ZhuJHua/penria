import { endpoint } from "@/server/endpoint";
import { handleRecordView } from "@/server/posts";
import { checkSameOriginWriteCsrf } from "@/server/security";

export const POST = endpoint(
  (request, params) => handleRecordView(request, params.id!),
  checkSameOriginWriteCsrf,
);
