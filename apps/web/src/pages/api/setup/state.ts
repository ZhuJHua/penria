import { endpoint } from "@/server/endpoint";
import { handleGetSetupState } from "@/server/setup";

export const GET = endpoint(handleGetSetupState);
