import { endpoint } from "../../../http/endpoint";
import { handleAdminDeleteCategory } from "../../../http/taxonomy";

export default endpoint((request, params) => handleAdminDeleteCategory(request, params.id!));
