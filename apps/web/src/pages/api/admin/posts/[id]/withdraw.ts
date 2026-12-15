import { endpoint } from "@/server/endpoint";
import { handleAdminWithdrawPost } from "@/server/posts";

export const POST = endpoint((request, params) => handleAdminWithdrawPost(request, params.id!));
