import { endpoint } from "@/server/endpoint";
import { handleAdminDeleteApiKey } from "@/server/settings";

export const DELETE = endpoint((request, params) => handleAdminDeleteApiKey(request, params.id!));
