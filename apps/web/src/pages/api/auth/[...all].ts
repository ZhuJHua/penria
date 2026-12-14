import { jsonError, withPasswordRotationLock } from "@/server/access";
import { endpoint } from "@/server/endpoint";
import { getRuntimeIfReady, withAuthCookies } from "@/server/runtime";

function withRetryAfter(response: Response): Response {
  if (response.status !== 429 || response.headers.has("retry-after")) return response;
  const retryAfter = response.headers.get("x-retry-after");
  if (!retryAfter) return response;
  const headers = new Headers(response.headers);
  headers.set("Retry-After", retryAfter);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function forward(request: Request) {
  const runtime = await getRuntimeIfReady();
  if (!runtime) {
    return jsonError("setup_required", 503, "Penria setup has not completed yet");
  }
  if (
    request.method === "POST" &&
    new URL(request.url).pathname.replace(/\/+$/, "").endsWith("/change-password")
  ) {
    const session = await runtime.auth.api
      .getSession({
        headers: request.headers,
        query: { disableRefresh: true },
        returnHeaders: true,
      })
      .then(withAuthCookies);
    if (session?.user.id) {
      return withPasswordRotationLock(session.user.id, async () =>
        withRetryAfter(await runtime.auth.handler(request)),
      );
    }
  }
  return withRetryAfter(await runtime.auth.handler(request));
}

export const GET = endpoint(forward);
export const POST = GET;
