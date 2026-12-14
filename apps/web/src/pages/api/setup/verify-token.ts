import { endpoint } from "@/server/endpoint";
import { checkSetupWriteCsrf } from "@/server/security";
import { handleVerifySetupToken } from "@/server/setup";

export const POST = endpoint(handleVerifySetupToken, checkSetupWriteCsrf);
