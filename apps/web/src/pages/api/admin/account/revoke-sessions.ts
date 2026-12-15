import { endpoint } from "@/server/endpoint";
import { handleAdminRevokeOtherSessions } from "@/server/settings";

export const POST = endpoint(handleAdminRevokeOtherSessions);
