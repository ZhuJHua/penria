import { endpoint } from "@/server/endpoint";
import { handleAdminCreatePost, handleAdminListPosts } from "@/server/posts";

export const GET = endpoint(handleAdminListPosts);
export const POST = endpoint(handleAdminCreatePost);
