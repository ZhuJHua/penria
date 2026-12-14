import { endpoint } from "@/server/endpoint";
import { handleAdminListSessions } from "@/server/settings";

export const GET = endpoint(handleAdminListSessions);
