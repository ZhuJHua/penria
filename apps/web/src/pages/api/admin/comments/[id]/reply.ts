import { handleAdminReplyComment } from "@/server/comments";
import { endpoint } from "@/server/endpoint";

export const POST = endpoint((request, params) => handleAdminReplyComment(request, params.id!));
