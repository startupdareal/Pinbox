import { defineConfig } from "prisma/config";

// The Prisma CLI doesn't read .env files. Load .env.local the same way Next.js does,
// using Node's built-in loader. A missing file is fine: the variable may already be set.
try {
  process.loadEnvFile(".env.local");
} catch {
  // No .env.local; rely on the environment.
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    // `pnpm db:seed` (prisma db seed) runs this.
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
