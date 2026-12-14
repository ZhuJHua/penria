import { endpoint } from "@/server/endpoint";
import { handleAdminPreviewPost } from "@/server/posts";
import { checkAdminWriteCsrf } from "@/server/security";

export const POST = endpoint(handleAdminPreviewPost, checkAdminWriteCsrf);
