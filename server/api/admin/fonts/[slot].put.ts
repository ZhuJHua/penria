import { endpoint } from "../../../http/endpoint";
import { handleAdminSetManualFont } from "../../../http/fonts";

export default endpoint((request, params) => handleAdminSetManualFont(request, params.slot!));
