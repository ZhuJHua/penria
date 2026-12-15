import { handleAdminModerateComment } from "@/server/comments";
import { endpoint } from "@/server/endpoint";

export const PATCH = endpoint((request, params) => handleAdminModerateComment(request, params.id!));
