import { endpoint } from "../../../http/endpoint";
import { handlePublicPage } from "../../../http/public";

export default endpoint((request, params) => handlePublicPage(request, params.slug!));
