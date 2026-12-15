import { endpoint } from "../../../http/endpoint";
import { handleAdminUpdateTag } from "../../../http/taxonomy";

export default endpoint((request, params) => handleAdminUpdateTag(request, params.id!));
