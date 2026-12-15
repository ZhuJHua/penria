import { endpoint } from "../../../http/endpoint";
import { handleAdminUploadFont } from "../../../http/fonts";

export default endpoint((request, params) => handleAdminUploadFont(request, params.slot!));
