import { isSafeAdminRedirect } from "../../shared/lib/site";
import { isPenriaBearer } from "../core";
import { getAdmin } from "./access";
import { getHost, getServerConfig } from "./runtime";
import { checkSetupWriteRequest } from "./setup-guard";
import { hsts, securityHeaders } from "./transport";

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

function forbidden() {
  return new Response("Forbidden", { status: 403 });
}

export async function checkSameOriginWriteCsrf(request: Request): Promise<Response | null> {
  if (safeMethods.has(request.method)) return null;
  const { headers } = request;
  const site = headers.get("sec-fetch-site");
  if (site !== null) return site === "same-origin" ? null : forbidden();

  const expected = new URL((await getServerConfig()).server.baseUrl).origin;
  const origin = headers.get("origin");
  if (origin !== null) return origin === expected ? null : forbidden();

  const referer = headers.get("referer");
  return referer && URL.parse(referer)?.origin === expected ? null : forbidden();
}

export async function checkAdminWriteCsrf(request: Request) {
  const { headers } = request;
  if (!headers.has("cookie") && isPenriaBearer(headers.get("authorization"))) return null;
  return checkSameOriginWriteCsrf(request);
}

export async function checkSetupWriteCsrf(request: Request) {
  return checkSetupWriteRequest(request, await getHost());
}

function pagePath(pathname: string) {
  return (
    pathname
      .toLowerCase()
      .replace(/\/+$/, "")
      .replace(/\/index\.html$/, "")
      .replace(/\.html$/, "") || "/"
  );
}

const adminPath = /^\/admin(?:\/|$)/;
const apiPath = /^\/api(?:\/|$)/;

export function checkApiWriteCsrf(request: Request, pathname: string) {
  const path = pathname.toLowerCase();
  if (!apiPath.test(path) || safeMethods.has(request.method)) return null;
  switch (path.split("/")[2]) {
    case "auth":
      return null;
    case "setup":
      return checkSetupWriteCsrf(request);
    case "admin":
      return checkAdminWriteCsrf(request);
    default:
      return checkSameOriginWriteCsrf(request);
  }
}

const sensitiveApiPath = /^\/api\/(?:auth|admin|setup)(?:\/|$)/;
const publicPath = /^\/(?:posts|categories|tags|archives|about|rss)(?:\/|$)/;

export async function pageRedirect(
  request: Request,
  url: URL,
  pathname: string,
  setupRequired: boolean,
) {
  const path = pagePath(pathname);
  const admin = adminPath.test(path);
  if (setupRequired) {
    return admin ||
      path === "/" ||
      publicPath.test(path) ||
      (path !== "/setup" && /^\/[a-z0-9-]+$/i.test(path))
      ? "/setup"
      : null;
  }
  if (path === "/setup") return "/admin";
  if (!admin) return null;

  const user = await getAdmin(request.headers);
  if (path === "/admin/login") {
    return user ? (isSafeAdminRedirect(url.searchParams.get("redirect")) ?? "/admin") : null;
  }
  if (user) return null;
  const target = isSafeAdminRedirect(url.pathname + url.search) ?? "/admin";
  return `/admin/login?redirect=${encodeURIComponent(target)}`;
}

export function isPublicDocument(pathname: string) {
  const path = pagePath(pathname);
  return !adminPath.test(path) && !apiPath.test(path) && !/^\/setup(?:\/|$)/.test(path);
}

export function secureResponse(response: Response, pathname: string, https: boolean) {
  const { headers } = response;
  for (const [key, value] of Object.entries(securityHeaders)) headers.set(key, value);
  if (https) headers.set("Strict-Transport-Security", hsts);
  const path = pagePath(pathname);
  if (
    adminPath.test(path) ||
    /^\/setup(?:\/|$)/.test(path) ||
    sensitiveApiPath.test(path) ||
    headers.has("set-cookie") ||
    ((apiPath.test(path) || response.status >= 400) && !headers.has("Cache-Control"))
  ) {
    headers.set("Cache-Control", "private, no-store");
  }
  if (headers.get("content-type")?.includes("text/html")) {
    const csp = headers.get("content-security-policy");
    if (!csp || !/\bframe-ancestors\b/i.test(csp)) {
      headers.append("Content-Security-Policy", "frame-ancestors 'none'");
    }
    if (!headers.has("Cache-Control")) {
      // Nuxt copies this internal 200 document's headers onto the outer error response.
      headers.set(
        "Cache-Control",
        path === "/__nuxt_error" ? "private, no-store" : "private, no-cache",
      );
    }
  }
  return response;
}
