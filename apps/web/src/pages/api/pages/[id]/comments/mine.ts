import { handleGetMyPendingComments } from "@/server/comments";
import { endpoint } from "@/server/endpoint";

export const GET = endpoint((request, params) =>
  handleGetMyPendingComments(request, { kind: "page", id: params.id! }),
);
