import { handleGetMyPendingComments } from "../../../../http/comments";
import { endpoint } from "../../../../http/endpoint";

export default endpoint((request, params) =>
  handleGetMyPendingComments(request, { kind: "post", id: params.id! }),
);
