import { endpoint } from "../../http/endpoint";
import { readMedia } from "../../http/media";

export default endpoint((request, params) => readMedia(request, params.path ?? ""));
