import { endpoint } from "../../../http/endpoint";
import { handlePublicFontAsset } from "../../../http/fonts";

export default endpoint((_request, params) => handlePublicFontAsset(params.bundle!, params.file!));
