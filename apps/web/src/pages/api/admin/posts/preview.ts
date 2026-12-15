import { endpoint } from "@/server/endpoint";
import { handleAdminPreviewPost } from "@/server/posts";

export const POST = endpoint(handleAdminPreviewPost);
