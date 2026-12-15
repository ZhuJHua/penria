import { endpoint } from "@/server/endpoint";
import { handleAdminDeleteTag, handleAdminUpdateTag } from "@/server/taxonomy";

export const PATCH = endpoint((request, params) => handleAdminUpdateTag(request, params.id!));
export const DELETE = endpoint((request, params) => handleAdminDeleteTag(request, params.id!));
