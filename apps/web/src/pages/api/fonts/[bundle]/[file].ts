import { endpoint } from "@/server/endpoint";
import { handlePublicFontAsset } from "@/server/fonts";

export const GET = endpoint((_request, params) =>
  handlePublicFontAsset(params.bundle!, params.file!),
);
