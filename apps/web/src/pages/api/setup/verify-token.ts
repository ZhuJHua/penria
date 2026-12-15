import { endpoint } from "@/server/endpoint";
import { handleVerifySetupToken } from "@/server/setup";

export const POST = endpoint(handleVerifySetupToken);
