import { endpoint } from "@/server/endpoint";
import { checkSetupWriteCsrf } from "@/server/security";
import { handleCompleteSetup } from "@/server/setup";

export const POST = endpoint(handleCompleteSetup, checkSetupWriteCsrf);
