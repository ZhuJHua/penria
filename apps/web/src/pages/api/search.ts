import { endpoint } from "@/server/endpoint";
import { handleSearchRequest } from "@/server/search";

export const GET = endpoint(handleSearchRequest);
