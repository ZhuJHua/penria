import { endpoint } from "@/server/endpoint";
import { handleAdminDiscardDraft } from "@/server/posts";

export const POST = endpoint((request, params) => handleAdminDiscardDraft(request, params.id!));
