import { endpoint } from "../../../../http/endpoint";
import { handleAdminReuseFont } from "../../../../http/fonts";

export default endpoint((request, params) => handleAdminReuseFont(request, params.slot!));
