import { SetupError } from "@penria/core";
import type { APIContext, APIRoute } from "astro";
import { jsonError } from "./access";

export function endpoint(
  handle: (request: Request, params: APIContext["params"]) => Promise<Response>,
  guard?: (request: Request) => Promise<Response | null>,
): APIRoute {
  return async ({ locals, request, params }) => {
    const bounded = locals.boundedRequest ?? request;
    const blocked = await guard?.(bounded);
    if (blocked) return blocked;
    try {
      return await handle(bounded, params);
    } catch (error) {
      if (error instanceof SetupError) return jsonError(error.code, error.status, error.message);
      throw error;
    }
  };
}
