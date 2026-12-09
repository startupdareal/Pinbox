// Every background job: its queue name, payload schema and queue settings.
// The web app enqueues (src/server/jobs/queue.ts); the worker runs them (worker/index.ts).
// Payloads carry ids only, never email content or tokens: pg-boss stores them in Postgres.

import { z } from "zod";
import type { QueuePolicy, SendOptions } from "pg-boss";

const userPayload = z.object({ userId: z.uuid() }).strict();

export type JobDefinition<S extends z.ZodType> = {
  /** Queue name in pg-boss. */
  name: string;
  payload: S;
  /** How jobs may overlap. With singletonKey = userId, the limit applies per user. */
  policy: QueuePolicy;
  /** Defaults for every job sent to this queue. */
  defaults: SendOptions;
  /** Key for deduplication, from the payload. */
  singletonKey: (payload: z.infer<S>) => string;
};

function define<S extends z.ZodType>(definition: JobDefinition<S>): JobDefinition<S> {
  return definition;
}

export const jobs = {
  /**
   * Import the last 30 days of Gmail after sign-in (PRD req. 9; task 4.4).
   * One per user at a time ("exclusive" + userId): signing in twice can't start two.
   */
  firstSync: define({
    name: "gmail-first-sync",
    payload: userPayload,
    policy: "exclusive",
    defaults: { retryLimit: 5, retryDelay: 30, retryBackoff: true, expireInSeconds: 30 * 60 },
    singletonKey: ({ userId }) => userId,
  }),
} as const;

export type JobName = keyof typeof jobs;
export type JobPayload<N extends JobName> = z.infer<(typeof jobs)[N]["payload"]>;
