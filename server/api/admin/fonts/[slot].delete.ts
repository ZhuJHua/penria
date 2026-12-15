import { endpoint } from "../../../http/endpoint";
import { handleAdminDeleteFont } from "../../../http/fonts";

export default endpoint((request, params) => handleAdminDeleteFont(request, params.slot!));
