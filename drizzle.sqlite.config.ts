import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./server/core/db/sqlite/schema.ts",
  out: "./drizzle/sqlite",
});
