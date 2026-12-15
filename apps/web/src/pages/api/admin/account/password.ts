import { endpoint } from "@/server/endpoint";
import { handleAdminChangePassword } from "@/server/settings";

export const POST = endpoint(handleAdminChangePassword);
