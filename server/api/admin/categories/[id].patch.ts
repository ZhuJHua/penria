import { endpoint } from "../../../http/endpoint";
import { handleAdminUpdateCategory } from "../../../http/taxonomy";

export default endpoint((request, params) => handleAdminUpdateCategory(request, params.id!));
