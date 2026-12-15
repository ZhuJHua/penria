import { endpoint } from "../../../../http/endpoint";
import { handleAdminWithdrawPost } from "../../../../http/posts";

export default endpoint((request, params) => handleAdminWithdrawPost(request, params.id!));
