import { endpoint } from "../../../http/endpoint";
import { handleAdminDeleteApiKey } from "../../../http/settings";

export default endpoint((request, params) => handleAdminDeleteApiKey(request, params.id!));
