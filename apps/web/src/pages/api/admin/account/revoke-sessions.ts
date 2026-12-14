import { endpoint } from "@/server/endpoint";
import { checkAdminWriteCsrf } from "@/server/security";
import { handleAdminRevokeOtherSessions } from "@/server/settings";

export const POST = endpoint(handleAdminRevokeOtherSessions, checkAdminWriteCsrf);
