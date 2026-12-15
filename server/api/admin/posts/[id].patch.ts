import { endpoint } from "../../../http/endpoint";
import { handleAdminSaveDraft } from "../../../http/posts";

export default endpoint((request, params) => handleAdminSaveDraft(request, params.id!));
