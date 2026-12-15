import { handleGetPublicComments } from "../../../http/comments";
import { endpoint } from "../../../http/endpoint";

export default endpoint((request, params) =>
  handleGetPublicComments(request, { kind: "post", id: params.id! }),
);
