// The background worker process: `pnpm worker` (or `pnpm worker:dev` to restart on changes).
// Runs Gmail sync and LLM jobs from the pg-boss queue, apart from the web app.

import { getEnv } from "@/env";
import { getDb } from "@/server/db";
import { log } from "@/server/log";
import { handlers } from "@/server/jobs/handlers";
import { getBoss } from "@/server/jobs/queue";
import { reconcileSyncSchedules, scheduleAdminCleanup } from "@/server/jobs/schedules";
import { registerHandlers } from "@/server/jobs/worker";
import { flushGmailUsage } from "@/server/gmail/usage";

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local: the environment may already be set.
  }
  getEnv(); // fails fast, with a list of what's missing

  // The same instance jobs use to enqueue (process-thread, schedules): one per process.
  const boss = await getBoss();
  // Gmail call counts for the admin area (D146), written after each job.
  const workers = await registerHandlers(boss, handlers, () => flushGmailUsage(getDb()));
  log.info("worker started", { queues: workers.length });
  try {
    await reconcileSyncSchedules({ db: getDb(), boss });
  } catch (error) {
    // Jobs still run; the schedules are checked again on the next start.
    log.error("could not reconcile sync schedules", { err: error });
  }
  try {
    await scheduleAdminCleanup(boss);
  } catch (error) {
    log.error("could not schedule the admin clean-up", { err: error });
  }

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
