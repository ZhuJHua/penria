import { defineHandler, getRouterParams, type H3Event } from "nitro/h3";
import { DomainError, MediaUploadError, MomentConflictError, SetupError } from "../core";
import { jsonError } from "./access";

export type RouteParams = Record<string, string | undefined>;

export function endpoint(handle: (request: Request, params: RouteParams) => Promise<Response>) {
  return defineHandler(async (event: H3Event): Promise<Response> => {
    const bounded =
      event.context.boundedRequest instanceof Request ? event.context.boundedRequest : event.req;
    const params = getRouterParams(event, { decode: true });
    try {
      return await handle(bounded, params);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      const message =
        error instanceof MomentConflictError || error instanceof MediaUploadError
          ? undefined
          : error.message;
      // Setup details can expose probe results; only the setup routes return them (mapSetupError).
      const details = error instanceof SetupError ? undefined : error.details;
      const headers = error.retryAfter ? { "Retry-After": String(error.retryAfter) } : undefined;
      return jsonError(error.code, error.status, message, details, headers);
    }
  });
}
