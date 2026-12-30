import { endpoint } from "../../../../../http/endpoint";
import { handleAdminGetPostRevision } from "../../../../../http/posts";

export default endpoint((request, params) =>
  handleAdminGetPostRevision(request, params.id!, params.revisionId!),
);
