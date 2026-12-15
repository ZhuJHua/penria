import { endpoint } from "../../../http/endpoint";
import { handleRecordView } from "../../../http/posts";

export default endpoint((request, params) => handleRecordView(request, params.id!));
