import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    // This is used by the CLI (Migrate/Introspection)
    // We expect DATABASE_URL to be set in .env or environment
    // Fallback for local dev if not set (though .env is preferred)
    url: process.env.DATABASE_URL ?? "file:./data/dev.db",
  },
});
