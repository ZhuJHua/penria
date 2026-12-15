import { endpoint } from "../../../http/endpoint";
import { deleteMedia } from "../../../http/media";

export default endpoint((request, params) => deleteMedia(request, params.id!));
