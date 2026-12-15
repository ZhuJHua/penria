import { endpoint } from "@/server/endpoint";
import { handleRecordView } from "@/server/posts";

export const POST = endpoint((request, params) => handleRecordView(request, params.id!));
