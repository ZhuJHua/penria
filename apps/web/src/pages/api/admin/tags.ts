import { endpoint } from "@/server/endpoint";
import { checkAdminWriteCsrf } from "@/server/security";
import { handleAdminCreateTag } from "@/server/taxonomy";

export const POST = endpoint(handleAdminCreateTag, checkAdminWriteCsrf);
