import { endpoint } from "@/server/endpoint";
import { checkSetupWriteCsrf } from "@/server/security";
import { handleTestSetupConnection } from "@/server/setup";

export const POST = endpoint(handleTestSetupConnection, checkSetupWriteCsrf);
