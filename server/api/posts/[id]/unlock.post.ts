import { endpoint } from "../../../http/endpoint";
import { handleUnlock } from "../../../http/post-access";

export default endpoint((request, params) => handleUnlock(request, params.id!));
