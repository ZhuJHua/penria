import { endpoint } from "../../../http/endpoint";
import { handleAdminDeleteTag } from "../../../http/taxonomy";

export default endpoint((request, params) => handleAdminDeleteTag(request, params.id!));
