import { endpoint } from "../../../http/endpoint";
import { handlePublicTag } from "../../../http/public";

export default endpoint((_request, params) => handlePublicTag(params.slug!));
