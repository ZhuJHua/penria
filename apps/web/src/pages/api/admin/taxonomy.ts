import { endpoint } from "@/server/endpoint";
import { handleAdminGetTaxonomy } from "@/server/taxonomy";

export const GET = endpoint(handleAdminGetTaxonomy);
