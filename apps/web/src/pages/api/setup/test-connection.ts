import { endpoint } from "@/server/endpoint";
import { handleTestSetupConnection } from "@/server/setup";

export const POST = endpoint(handleTestSetupConnection);
