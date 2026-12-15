import { endpoint } from "../../../../http/endpoint";
import { handleAdminDiscardDraft } from "../../../../http/posts";

export default endpoint((request, params) => handleAdminDiscardDraft(request, params.id!));
