import { endpoint } from "@/server/endpoint";
import { readMedia } from "@/server/media";

export const GET = endpoint((request, params) => readMedia(request, params.path ?? ""));
export const HEAD = GET;
