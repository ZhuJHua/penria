import { endpoint } from "@/server/endpoint";
import {
  handleAdminDeleteFont,
  handleAdminUpdateFontWeights,
  handleAdminUploadFont,
} from "@/server/fonts";

export const POST = endpoint((request, params) => handleAdminUploadFont(request, params.slot!));
export const PATCH = endpoint((request, params) =>
  handleAdminUpdateFontWeights(request, params.slot!),
);
export const DELETE = endpoint((request, params) => handleAdminDeleteFont(request, params.slot!));
