// Connects pg-boss queues to handlers. worker/index.ts runs this in its own process.

import type { Job, PgBoss } from "pg-boss";
import { log } from "../log";
import { jobs, type JobName } from "./definitions";
import type { JobHandlers } from "./handlers";

const workerLog = log.child({ module: "worker" });

/**
 * Registers a handler for every queue. A payload that fails validation is an error (the
 * job fails and pg-boss retries or gives up); a thrown handler error makes pg-boss retry
 * with backoff, as set in the job's defaults.
 */
export async function registerHandlers(
  boss: Pick<PgBoss, "work">,
  handlers: JobHandlers,
  /** Runs after every job, done or failed (the Gmail usage flush, D146). Never fails a job. */
  afterJob: () => Promise<void> = async () => {},
): Promise<string[]> {
  const ids: string[] = [];
  for (const name of Object.keys(jobs) as JobName[]) {
    const job = jobs[name];
    const handler = handlers[name] as (payload: unknown) => Promise<void>;
    const options = { localConcurrency: job.localConcurrency ?? 1 };
    const id = await boss.work(job.name, options, async (batch: Job<object>[]) => {
      for (const item of batch) {
        const started = Date.now();
        const jobLog = workerLog.child({ job: job.name, jobId: item.id });
        try {
          await handler(job.payload.parse(item.data));
          jobLog.info("job done", { ms: Date.now() - started });
        } catch (error) {
          jobLog.error("job failed", { err: error, ms: Date.now() - started });
          throw error;
        } finally {
          await afterJob().catch((error: unknown) =>
            jobLog.warn("after-job step failed", { err: error }),
          );
        }
      }
    });
    ids.push(id);
  }
  return ids;
}
