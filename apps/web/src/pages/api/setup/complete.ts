import { endpoint } from "@/server/endpoint";
import { handleCompleteSetup } from "@/server/setup";

export const POST = endpoint(handleCompleteSetup);
