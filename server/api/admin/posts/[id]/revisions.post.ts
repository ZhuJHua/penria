import { endpoint } from "../../../../http/endpoint";
import { handleAdminCreatePostRevision } from "../../../../http/posts";

export default endpoint((request, params) => handleAdminCreatePostRevision(request, params.id!));
