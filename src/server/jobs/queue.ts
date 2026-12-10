// The job queue (pg-boss on the app's Postgres, in its own "pgboss" schema).
// Used by both the web app (to enqueue) and the worker (to run jobs), so it must not
// import Next.js-only modules.

import { PgBoss, type SendOptions } from "pg-boss";
import { getEnv } from "@/env";
import { log } from "../log";
import { jobs, type JobName, type JobPayload } from "./definitions";

const queueLog = log.child({ module: "queue" });

/** Starts pg-boss and creates every queue in `jobs` (pg-boss 12 needs queues created). */
export async function startBoss(connectionString: string): Promise<PgBoss> {
  const boss = new PgBoss({ connectionString, schema: "pgboss" });
  // pg-boss reports background errors (lost connection…) as events; log them, don't crash.
  boss.on("error", (error) => queueLog.error("pg-boss error", { err: error }));
  await boss.start();
  for (const job of Object.values(jobs)) {
    await boss.createQueue(job.name, { policy: job.policy });
  }
  return boss;
}

// One started instance per process, created on first use.
const globalForBoss = globalThis as unknown as { pinboxBoss?: Promise<PgBoss> };

export function getBoss(): Promise<PgBoss> {
  globalForBoss.pinboxBoss ??= startBoss(getEnv().DATABASE_URL).catch((error: unknown) => {
    // Don't cache a failed start: the next call tries again.
    globalForBoss.pinboxBoss = undefined;
    throw error;
  });
  return globalForBoss.pinboxBoss;
}

export type Sender = Pick<PgBoss, "send">;

/**
 * Adds a job. Validates the payload first, so a bad call fails here and not in the
 * worker. Returns the job id, or null when an identical job is already queued or running.
 */
export async function enqueue<N extends JobName>(
  name: N,
  payload: JobPayload<N>,
  sender?: Sender,
  /** Extra send options for this job, e.g. startAfter. */
  options?: SendOptions,
): Promise<string | null> {
  const job = jobs[name];
  const data = job.payload.parse(payload) as JobPayload<N>;
  const boss = sender ?? (await getBoss());
  const id = await boss.send(job.name, data, {
    ...job.defaults,
    ...options,
    singletonKey: job.singletonKey(data as never),
  });
  queueLog.info(id ? "job queued" : "job already queued", { job: job.name, jobId: id });
  return id;
}
