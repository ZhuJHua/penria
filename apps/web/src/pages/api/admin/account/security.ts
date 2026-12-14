import { endpoint } from "@/server/endpoint";
import { handleAdminGetSecurityOverview } from "@/server/settings";

export const GET = endpoint(handleAdminGetSecurityOverview);
