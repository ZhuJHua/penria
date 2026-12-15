import { handleAdminReplyComment } from "../../../../http/comments";
import { endpoint } from "../../../../http/endpoint";

export default endpoint((request, params) => handleAdminReplyComment(request, params.id!));
