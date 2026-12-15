import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./server/core/db/postgres/schema.ts",
  out: "./drizzle/postgres",
});
