import { endpoint } from "../../../http/endpoint";
import { handleAdminGetPost } from "../../../http/posts";

export default endpoint((request, params) => handleAdminGetPost(request, params.id!));
