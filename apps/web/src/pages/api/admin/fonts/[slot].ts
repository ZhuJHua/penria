import { endpoint } from "@/server/endpoint";
import {
  handleAdminDeleteFont,
  handleAdminUpdateFontWeights,
  handleAdminUploadFont,
} from "@/server/fonts";
import { checkAdminWriteCsrf } from "@/server/security";

export const POST = endpoint(
  (request, params) => handleAdminUploadFont(request, params.slot!),
  checkAdminWriteCsrf,
);
export const PATCH = endpoint(
  (request, params) => handleAdminUpdateFontWeights(request, params.slot!),
  checkAdminWriteCsrf,
);
export const DELETE = endpoint(
  (request, params) => handleAdminDeleteFont(request, params.slot!),
  checkAdminWriteCsrf,
);
