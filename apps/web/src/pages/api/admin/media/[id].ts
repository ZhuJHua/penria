import { endpoint } from "@/server/endpoint";
import { deleteMedia } from "@/server/media";

export const DELETE = endpoint((request, params) => deleteMedia(request, params.id!));
