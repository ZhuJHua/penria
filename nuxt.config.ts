import tailwindcss from "@tailwindcss/vite";

export default defineNuxtConfig({
  compatibilityDate: "2026-12-15",
  devtools: { enabled: false },
  telemetry: false,
  css: ["~/assets/css/app.css"],
  vite: {
    plugins: [tailwindcss()],
  },
  nitro: {
    traceDeps: ["sharp", "cn-font-split", "koffi", "pg", "redis"],
    rolldownConfig: {
      external: [
        /^sharp(?:\/|$)/,
        /^cn-font-split(?:\/|$)/,
        /^koffi(?:\/|$)/,
        /^pg(?:\/|$)/,
        /^redis(?:\/|$)/,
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
