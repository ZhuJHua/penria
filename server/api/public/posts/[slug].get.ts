import { endpoint } from "../../../http/endpoint";
import { handlePublicPost } from "../../../http/public";

export default endpoint((request, params) => handlePublicPost(request, params.slug!));
