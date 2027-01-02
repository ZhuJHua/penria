import { resolve } from "node:path";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      "#shared": resolve(import.meta.dirname, "shared"),
      "~": resolve(import.meta.dirname, "app"),
      "@": resolve(import.meta.dirname, "app"),
      "~~": resolve(import.meta.dirname),
      "@@": resolve(import.meta.dirname),
    },
  },
  test: {
    environment: "node",
    include: [
      "shared/**/*.test.ts",
      "server/**/*.test.ts",
      "app/**/*.test.ts",
      "packages/**/*.test.ts",
      "tests/**/*.test.ts",
    ],
  },
});
