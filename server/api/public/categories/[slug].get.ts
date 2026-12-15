import { endpoint } from "../../../http/endpoint";
import { handlePublicCategory } from "../../../http/public";

export default endpoint((_request, params) => handlePublicCategory(params.slug!));
