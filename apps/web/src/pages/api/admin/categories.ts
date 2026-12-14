import { endpoint } from "@/server/endpoint";
import { checkAdminWriteCsrf } from "@/server/security";
import { handleAdminCreateCategory } from "@/server/taxonomy";

export const POST = endpoint(handleAdminCreateCategory, checkAdminWriteCsrf);
