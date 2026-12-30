import { endpoint } from "../../../../../../http/endpoint";
import { handleAdminRestorePostRevision } from "../../../../../../http/posts";

export default endpoint((request, params) =>
  handleAdminRestorePostRevision(request, params.id!, params.revisionId!),
);
