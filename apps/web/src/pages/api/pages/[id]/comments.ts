import { handleGetPublicComments, handleSubmitComment } from "@/server/comments";
import { endpoint } from "@/server/endpoint";

export const GET = endpoint((request, params) =>
  handleGetPublicComments(request, { kind: "page", id: params.id! }),
);
export const POST = endpoint((request, params) =>
  handleSubmitComment(request, { kind: "page", id: params.id! }),
);
