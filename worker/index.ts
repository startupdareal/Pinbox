// The background worker process: `pnpm worker` (or `pnpm worker:dev` to restart on changes).
// Runs Gmail sync and LLM jobs from the pg-boss queue, apart from the web app.

import { getEnv } from "@/env";
import { log } from "@/server/log";
import { handlers } from "@/server/jobs/handlers";
import { startBoss } from "@/server/jobs/queue";
import { registerHandlers } from "@/server/jobs/worker";

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local: the environment may already be set.
  }
  const env = getEnv(); // fails fast, with a list of what's missing

  const boss = await startBoss(env.DATABASE_URL);
  const workers = await registerHandlers(boss, handlers);
  log.info("worker started", { queues: workers.length });

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info("worker stopping", { signal });
    // Graceful: let running jobs finish (up to 30 s) before closing the connection.
    await boss.stop({ graceful: true, timeout: 30_000 });
    process.exit(0);
  };
  process.on("SIGINT", () => void stop("SIGINT"));
  process.on("SIGTERM", () => void stop("SIGTERM"));
}

main().catch((error: unknown) => {
  log.error("worker failed to start", { err: error });
  process.exit(1);
});
