import { endpoint } from "../../../http/endpoint";
import { handleAdminDeletePost } from "../../../http/posts";

export default endpoint((request, params) => handleAdminDeletePost(request, params.id!));
