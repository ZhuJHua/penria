import type { PenriaRuntime } from "../core";
import { jsonError, noStoreJson, withAdmin } from "./access";
import { endpoint } from "./endpoint";

export function adminContent(
  handle: (
    runtime: PenriaRuntime,
    request: Request,
    authorId: string,
    id: string,
  ) => Promise<Response>,
) {
  return endpoint((request, params) =>
    withAdmin(request, ({ runtime, admin }) => handle(runtime, request, admin.id, params.id!)),
  );
}

export function contentResult(key: "page" | "moment" | "deleted", value: unknown, status = 200) {
  return value ? noStoreJson({ [key]: value }, status) : jsonError("not_found", 404);
}
