import { endpoint } from "@/server/endpoint";
import { handleAdminGetSettings, handleAdminUpdateSettings } from "@/server/settings";

export const GET = endpoint(handleAdminGetSettings);
export const PUT = endpoint(handleAdminUpdateSettings);
