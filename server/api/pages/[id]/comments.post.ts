import { handleSubmitComment } from "../../../http/comments";
import { endpoint } from "../../../http/endpoint";

export default endpoint((request, params) =>
  handleSubmitComment(request, { kind: "page", id: params.id! }),
);
