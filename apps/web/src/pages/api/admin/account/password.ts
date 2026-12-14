import { endpoint } from "@/server/endpoint";
import { checkAdminWriteCsrf } from "@/server/security";
import { handleAdminChangePassword } from "@/server/settings";

export const POST = endpoint(handleAdminChangePassword, checkAdminWriteCsrf);
