import { endpoint } from "@/server/endpoint";
import { handleLike } from "@/server/posts";

export const PUT = endpoint((request, params) => handleLike(request, params.id!));

export const GET = endpoint((request, params) => handleLike(request, params.id!));
export const POST = PUT;
