import { MomentConflictError, type PenriaRuntime } from "@penria/core";
import { jsonError, noStoreJson, requireAdmin } from "./access";
import { endpoint } from "./endpoint";
import { mapPostError } from "./posts";
import { getRuntime } from "./runtime";
import { checkAdminWriteCsrf } from "./security";

export function adminContent(
  handle: (
    runtime: PenriaRuntime,
    request: Request,
    authorId: string,
    id: string,
  ) => Promise<Response>,
) {
  return endpoint(async (request, params) => {
    const session = await requireAdmin(request);
    if (!session.ok) return session.response;
    try {
      return await handle(await getRuntime(), request, session.admin.id, params.id!);
    } catch (error) {
      if (error instanceof MomentConflictError) return jsonError(error.code, error.status);
      return mapPostError(error);
    }
  }, checkAdminWriteCsrf);
}

export function contentResult(key: "page" | "moment" | "deleted", value: unknown, status = 200) {
  return value ? noStoreJson({ [key]: value }, status) : jsonError("not_found", 404);
}
