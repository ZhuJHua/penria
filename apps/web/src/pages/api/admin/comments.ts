import { handleAdminListComments } from "@/server/comments";
import { endpoint } from "@/server/endpoint";

export const GET = endpoint(handleAdminListComments);
