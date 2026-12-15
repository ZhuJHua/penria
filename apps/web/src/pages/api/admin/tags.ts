import { endpoint } from "@/server/endpoint";
import { handleAdminCreateTag } from "@/server/taxonomy";

export const POST = endpoint(handleAdminCreateTag);
