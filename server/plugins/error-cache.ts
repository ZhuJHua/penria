import { definePlugin } from "nitro";

// H3 can reject malformed URLs before any middleware runs.
export function preventErrorCaching(response: Response) {
  if (response.status >= 400 && !response.headers.has("Cache-Control")) {
    response.headers.set("Cache-Control", "private, no-store");
  }
}

export default definePlugin((nitroApp) => {
  nitroApp.hooks.hook("response", preventErrorCaching);
});
