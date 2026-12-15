import { endpoint } from "../../../http/endpoint";
import { handleAdminUpdateFontWeights } from "../../../http/fonts";

export default endpoint((request, params) => handleAdminUpdateFontWeights(request, params.slot!));
