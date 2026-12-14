import { endpoint } from "@/server/endpoint";
import { listMedia, uploadMedia } from "@/server/media";
import { checkAdminWriteCsrf } from "@/server/security";

export const GET = endpoint(listMedia);
export const POST = endpoint(uploadMedia, checkAdminWriteCsrf);
