import { endpoint } from "@/server/endpoint";
import { handleAdminDeletePost, handleAdminGetPost, handleAdminSaveDraft } from "@/server/posts";

export const GET = endpoint((request, params) => handleAdminGetPost(request, params.id!));
export const PATCH = endpoint((request, params) => handleAdminSaveDraft(request, params.id!));
export const DELETE = endpoint((request, params) => handleAdminDeletePost(request, params.id!));
