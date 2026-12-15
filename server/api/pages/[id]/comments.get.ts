import { handleGetPublicComments } from "../../../http/comments";
import { endpoint } from "../../../http/endpoint";

export default endpoint((request, params) =>
  handleGetPublicComments(request, { kind: "page", id: params.id! }),
);
