import { endpoint } from "../../../../http/endpoint";
import { handleAdminPublishPost } from "../../../../http/posts";

export default endpoint((request, params) => handleAdminPublishPost(request, params.id!));
