import { endpoint } from "@/server/endpoint";
import { handleAdminPublishPost } from "@/server/posts";

export const POST = endpoint((request, params) => handleAdminPublishPost(request, params.id!));
