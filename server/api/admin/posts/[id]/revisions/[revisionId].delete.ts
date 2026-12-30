import { endpoint } from "../../../../../http/endpoint";
import { handleAdminDeletePostRevision } from "../../../../../http/posts";

export default endpoint((request, params) =>
  handleAdminDeletePostRevision(request, params.id!, params.revisionId!),
);
