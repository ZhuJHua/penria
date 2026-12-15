import { handleAdminModerateComment } from "../../../http/comments";
import { endpoint } from "../../../http/endpoint";

export default endpoint((request, params) => handleAdminModerateComment(request, params.id!));
