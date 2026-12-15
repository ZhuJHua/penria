import { endpoint } from "@/server/endpoint";
import { handleAdminCreateApiKey, handleAdminListApiKeys } from "@/server/settings";

export const GET = endpoint(handleAdminListApiKeys);
export const POST = endpoint(handleAdminCreateApiKey);
