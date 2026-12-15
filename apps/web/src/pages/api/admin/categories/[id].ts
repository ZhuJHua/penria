import { endpoint } from "@/server/endpoint";
import { handleAdminDeleteCategory, handleAdminUpdateCategory } from "@/server/taxonomy";

export const PATCH = endpoint((request, params) => handleAdminUpdateCategory(request, params.id!));
export const DELETE = endpoint((request, params) => handleAdminDeleteCategory(request, params.id!));
