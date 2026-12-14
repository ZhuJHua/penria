import { endpoint } from "@/server/endpoint";
import { checkAdminWriteCsrf } from "@/server/security";
import { handleAdminGetSettings, handleAdminUpdateSettings } from "@/server/settings";

export const GET = endpoint(handleAdminGetSettings);
export const PUT = endpoint(handleAdminUpdateSettings, checkAdminWriteCsrf);
