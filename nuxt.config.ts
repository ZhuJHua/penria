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
  features: {
    inlineStyles: false,
  },
  experimental: {
    // Registers the plugin only; public pages opt in through definePageMeta.
    viewTransition: true,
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
    "build:manifest"(manifest) {
      for (const chunk of Object.values(manifest)) {
        if (chunk.isEntry && chunk.dynamicImports) {
          chunk.dynamicImports = chunk.dynamicImports.filter((i) => !SKIP_ENTRY_PREFETCH.has(i));
        }
      }
    },
  },
  app: {
    viewTransition: false,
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
    traceDeps: ["sharp", "cn-font-split", "koffi", "pg", "shiki"],
    rolldownConfig: {
      external: [
        /^sharp(?:\/|$)/,
        /^cn-font-split(?:\/|$)/,
        /^koffi(?:\/|$)/,
        /^pg(?:\/|$)/,
        /^shiki(?:\/|$)/,
      ],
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
