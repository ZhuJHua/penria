import node from "@astrojs/node";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import type { AstroIntegration } from "astro";
import { defineConfig } from "astro/config";
import { captureTransport } from "./transport";

function penriaDevTransport(): AstroIntegration {
  return {
    name: "penria-dev-transport",
    hooks: {
      "astro:server:setup": ({ server }) => {
        server.middlewares.use((req, _res, next) => {
          Reflect.set(req, Symbol.for("astro.locals"), captureTransport(req));
          next();
        });
      },
      "astro:server:done": async () => {
        await globalThis.penria?.shutdown();
        globalThis.penria = undefined;
      },
    },
  };
}

export default defineConfig({
  output: "server",
  markdown: { syntaxHighlight: false },
  adapter: node({ mode: "middleware", bodySizeLimit: 0 }),
  integrations: [react(), penriaDevTransport()],
  trailingSlash: "ignore",
  server: { port: 3000 },
  security: {
    checkOrigin: false,
    csp: {
      algorithm: "SHA-256",
      scriptDirective: { strictDynamic: true },
      styleDirective: {
        resources: [
          { resource: "'self'", kind: "element" },
          { resource: "'unsafe-inline'", kind: "attribute" },
        ],
      },
    },
  },
  vite: {
    plugins: [tailwindcss()],
    resolve: { tsconfigPaths: true },
    ssr: {
      noExternal: [/^@penria\//],
      external: ["sharp", "cn-font-split", "pg", "redis"],
    },
    environments: {
      client: {
        build: {
          rolldownOptions: {
            output: {
              codeSplitting: {
                groups: [{ name: "editing-model", test: /[\\/]node_modules[\\/]prosemirror-/ }],
              },
            },
          },
        },
      },
    },
  },
});
