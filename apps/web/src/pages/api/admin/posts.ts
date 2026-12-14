import { endpoint } from "@/server/endpoint";
import { handleAdminCreatePost, handleAdminListPosts } from "@/server/posts";
import { checkAdminWriteCsrf } from "@/server/security";

export const GET = endpoint(handleAdminListPosts);
export const POST = endpoint(handleAdminCreatePost, checkAdminWriteCsrf);
