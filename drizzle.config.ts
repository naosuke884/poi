import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: ["./worker/auth/schema.ts", "./worker/board/schema.ts"],
  out: "./drizzle",
});
