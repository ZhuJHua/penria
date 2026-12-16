import { randomBytes } from "node:crypto";
import { definePlugin } from "nitro";
import type { H3Event } from "nitro/h3";
import { getHost } from "../http/runtime";
import { isPublicDocument } from "../http/security";

const SCRIPT_OPEN_TAG_RE = /<script\b(?![^>]*\bnonce=)([^>]*)>/gi;

export function injectScriptNonce(htmlFragment: string, nonce: string): string {
  return htmlFragment.replace(SCRIPT_OPEN_TAG_RE, `<script nonce="${nonce}"$1>`);
}

export interface CspOptions {
  nonce: string;
  allowHitokoto?: boolean;
  allowTurnstile?: boolean;
  analyticsOrigin?: string;
  dev?: boolean;
}

export function buildDocumentCsp({
  nonce,
  allowHitokoto = false,
  allowTurnstile = false,
  analyticsOrigin,
  dev = false,
}: CspOptions): string {
  const scriptSrc = ["'self'", `'nonce-${nonce}'`];
  if (allowTurnstile) scriptSrc.push("https://challenges.cloudflare.com");
  if (analyticsOrigin) scriptSrc.push(analyticsOrigin);

  const connectSrc = ["'self'"];
  if (allowHitokoto) connectSrc.push("https://v1.hitokoto.cn");
  if (analyticsOrigin) connectSrc.push(analyticsOrigin);
  if (dev) connectSrc.push("ws:", "wss:");

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    `connect-src ${connectSrc.join(" ")}`,
    ...(allowTurnstile ? ["frame-src https://challenges.cloudflare.com"] : []),
    "img-src 'self' https: data: blob:",
    "media-src 'self' https:",
    "font-src 'self' data:",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
  ];
  return directives.join("; ");
}

export interface RenderHtmlSections {
  head: string[];
  bodyPrepend: string[];
  body: string[];
  bodyAppend: string[];
}

export function applyCspNonceToHtml(
  html: RenderHtmlSections,
  event: H3Event,
  options: Omit<CspOptions, "nonce"> = {},
): string {
  const nonce = randomBytes(16).toString("base64");
  event.context.cspNonce = nonce;
  // Inject nonces only into Nuxt/Unhead-managed sections, never into html.body user content.
  html.head = html.head.map((chunk) => injectScriptNonce(chunk, nonce));
  html.bodyPrepend = html.bodyPrepend.map((chunk) => injectScriptNonce(chunk, nonce));
  html.bodyAppend = html.bodyAppend.map((chunk) => injectScriptNonce(chunk, nonce));

  const csp = buildDocumentCsp({ nonce, ...options });
  event.res.headers.set("Content-Security-Policy", csp);
  return nonce;
}

export default definePlugin((nitroApp) => {
  nitroApp.hooks.hook("render:html", async (html, { event }) => {
    const host = await getHost();
    const runtime = host.getRuntime();
    const allowTurnstile = Boolean(runtime?.config.auth.turnstile?.siteKey);
    const pathname = event.url.pathname;
    let allowHitokoto = false;
    let analyticsOrigin: string | undefined;
    if (runtime && isPublicDocument(pathname)) {
      const settings = await runtime.settings.getPublic();
      allowHitokoto = settings.captionMode === "hitokoto";
      const scriptUrl = settings.head.analytics?.scriptUrl;
      if (scriptUrl) {
        try {
          const parsed = new URL(scriptUrl);
          if (parsed.protocol === "https:") analyticsOrigin = parsed.origin;
        } catch {
          analyticsOrigin = undefined;
        }
      }
    }
    applyCspNonceToHtml(html, event, {
      allowHitokoto,
      allowTurnstile,
      analyticsOrigin,
      dev: import.meta.dev,
    });
  });
});
