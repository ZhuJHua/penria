import { endpoint } from "../../../../http/endpoint";
import { handleAdminListPostRevisions } from "../../../../http/posts";

export default endpoint((request, params) => handleAdminListPostRevisions(request, params.id!));
