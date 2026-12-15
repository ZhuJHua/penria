import { endpoint } from "@/server/endpoint";
import { handleAdminCreateCategory } from "@/server/taxonomy";

export const POST = endpoint(handleAdminCreateCategory);
