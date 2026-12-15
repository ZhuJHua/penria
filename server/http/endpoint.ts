import { defineHandler, getRouterParams, type H3Event } from "nitro/h3";
import { SetupError } from "../core";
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
      if (error instanceof SetupError) return jsonError(error.code, error.status, error.message);
      throw error;
    }
  });
}
