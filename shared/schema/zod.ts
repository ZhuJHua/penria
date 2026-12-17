import { z } from "zod";

// Disable Zod v4's Function()-based JIT compiler in browser environments where CSP blocks unsafe-eval.
if ("document" in globalThis) {
  z.config({ jitless: true });
}

export { z };
