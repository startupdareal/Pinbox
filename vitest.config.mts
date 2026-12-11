import path from "node:path";
import { defineConfig } from "vitest/config";

const dbTests = "tests/db/**/*.db.test.ts";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "tests/stubs/server-only.ts"),
    },
  },
  test: {
    // next-auth imports "next/server" without a file extension, which Node's ESM loader
    // rejects. Letting Vite bundle it resolves the import the way Next.js does.
    server: { deps: { inline: ["next-auth"] } },
    projects: [
      {
        // Logic tests: plain Node.
        extends: true,
        test: {
          name: "unit",
          include: [
            "src/**/*.test.ts",
            "tests/**/*.test.ts",
            "worker/**/*.test.ts",
            "prisma/**/*.test.ts",
            "evals/**/*.test.ts",
          ],
          exclude: [dbTests],
          environment: "node",
        },
      },
      {
        // Component tests: a browser-like DOM (jsdom) with Testing Library.
        extends: true,
        test: {
          name: "ui",
          include: ["src/**/*.test.tsx", "tests/**/*.test.tsx"],
          environment: "jsdom",
          setupFiles: ["tests/setup-ui.ts"],
        },
      },
      {
        // Needs Postgres (`pnpm db:up`). Runs against pinbox_test, one file at a time.
        extends: true,
        test: {
          name: "db",
          include: [dbTests],
          environment: "node",
          globalSetup: ["tests/db/global-setup.ts"],
          fileParallelism: false,
        },
      },
    ],
  },
});
