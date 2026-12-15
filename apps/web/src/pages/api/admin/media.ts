import { endpoint } from "@/server/endpoint";
import { listMedia, uploadMedia } from "@/server/media";

export const GET = endpoint(listMedia);
export const POST = endpoint(uploadMedia);
