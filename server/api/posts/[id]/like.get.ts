import { endpoint } from "../../../http/endpoint";
import { handleLike } from "../../../http/posts";

export default endpoint((request, params) => handleLike(request, params.id!));
