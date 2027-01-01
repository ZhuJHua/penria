import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { THEME_BOOT_SCRIPT } from "./shared/lib/theme";

const SKIP_ENTRY_PREFETCH = new Set([
  "layouts/admin.vue",
  "layouts/setup.vue",
  "components/public/KatexStyles.vue",
  "components/public/motif/MotifStage.vue",
]);

export default defineNuxtConfig({
  compatibilityDate: "2026-12-15",
  modules: ["@pinia/nuxt"],
  devtools: { enabled: false },
  telemetry: false,
  sourcemap: {
    server: false,
    client: false,
  },
  features: {
    inlineStyles: false,
  },
  experimental: {
    // Work around Nuxt stable-entry (#entry) + Vite 8 __vite__mapDeps CSS hash staleness behind immutable CDNs.
    entryImportMap: false,
    defaults: {
      nuxtLink: {
        // Disable eager link prefetching to keep inline link rendering and avoid post-hydration chunk storms.
        prefetch: false,
      },
    },
  },
  hooks: {
    ready(nuxt) {
      // nuxt.config.ts runs in Node/jiti before Vite defines import.meta.dev; gate strictly on nuxt.options.dev.
      if (nuxt.options.dev) {
        nuxt.hook("pages:extend", (pages) => {
          pages.push({
            name: "design-gallery",
            path: "/__design",
            file: fileURLToPath(
              new URL("./app/components/design/DesignGalleryPage.vue", import.meta.url),
            ),
          });
        });
      }
    },
    "build:manifest"(manifest) {
      for (const chunk of Object.values(manifest)) {
        if (chunk.isEntry && chunk.dynamicImports) {
          chunk.dynamicImports = chunk.dynamicImports.filter((i) => !SKIP_ENTRY_PREFETCH.has(i));
        }
      }
    },
  },
  app: {
    head: {
      charset: "utf-8",
      viewport: "width=device-width, initial-scale=1, viewport-fit=cover",
      script: [{ key: "penria-theme-boot", innerHTML: THEME_BOOT_SCRIPT }],
    },
  },
  css: ["~/assets/css/app.css"],
  vite: {
    plugins: [tailwindcss()],
  },
  nitro: {
    compressPublicAssets: { gzip: true, brotli: true },
    traceDeps: ["sharp", "pg", "shiki"],
    rolldownConfig: {
      external: [/^sharp(?:\/|$)/, /^pg(?:\/|$)/, /^shiki(?:\/|$)/],
    },
  },
  typescript: {
    strict: true,
    typeCheck: false,
    tsConfig: {
      compilerOptions: {
        noUncheckedIndexedAccess: true,
        noImplicitOverride: true,
        noFallthroughCasesInSwitch: true,
      },
    },
  },
});
