import { endpoint } from "@/server/endpoint";
import { handleUnlock } from "@/server/post-access";
export const POST = endpoint((request, params) => handleUnlock(request, params.id!));
