// Every background job: its queue name, payload schema and queue settings.
// The web app enqueues (src/server/jobs/queue.ts); the worker runs them (worker/index.ts).
// Payloads carry ids only, never email content or tokens: pg-boss stores them in Postgres.

import { z } from "zod";
import type { QueuePolicy, SendOptions } from "pg-boss";

const userPayload = z.object({ userId: z.uuid() }).strict();
const boardPayload = z.object({ userId: z.uuid(), boardId: z.uuid() }).strict();
/** threadId is Pinbox's Thread.id (a UUID), not Gmail's thread id. */
const threadPayload = z.object({ userId: z.uuid(), threadId: z.uuid() }).strict();
/** pass 1 runs right after "Desconectar Gmail", pass 2 after running jobs have ended. */
const deletePayload = z
  .object({ userId: z.uuid(), pass: z.union([z.literal(1), z.literal(2)]) })
  .strict();
/** One "Sugerir quadros" request: the batch id is made when the request starts (D202). */
const suggestPayload = z.object({ userId: z.uuid(), batchId: z.uuid() }).strict();
/** Jobs for the whole app, not one user. */
const noPayload = z.object({}).strict();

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
  /** Jobs of this queue the worker runs at once. Default 1. */
  localConcurrency?: number;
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
  /**
   * Ongoing sync from Gmail's history (PRD req. 10; task 4.5). Sent by each user's
   * schedule (jobs/schedules.ts). "exclusive" + userId: never two syncs for one user.
   */
  historySync: define({
    name: "gmail-history-sync",
    payload: userPayload,
    policy: "exclusive",
    defaults: { retryLimit: 2, retryDelay: 60, retryBackoff: true, expireInSeconds: 30 * 60 },
    singletonKey: ({ userId }) => userId,
  }),
  /**
   * Analyze one thread with the user's LLM and write its note (task 5.3). Queued by sync
   * as soon as a new or changed thread is saved. "stately" + threadId: at most one
   * queued and one running per thread, so a thread that changes while it's being
   * analyzed gets one more run, never a pile of them.
   */
  /**
   * Retire notes that stopped being relevant (PRD req. 29; task 4.6). Queued after each
   * sync and by a daily schedule. "stately" + userId: one queued and one running at most.
   */
  noteLifecycle: define({
    name: "note-lifecycle",
    payload: userPayload,
    policy: "stately",
    defaults: { retryLimit: 3, retryDelay: 30, retryBackoff: true, expireInSeconds: 5 * 60 },
    singletonKey: ({ userId }) => userId,
  }),
  processThread: define({
    name: "process-thread",
    payload: threadPayload,
    policy: "stately",
    defaults: { retryLimit: 3, retryDelay: 30, retryBackoff: true, expireInSeconds: 5 * 60 },
    singletonKey: ({ threadId }) => threadId,
    // LLM calls take seconds; Gmail's per-user pacer (quota.ts) still bounds the fetches.
    localConcurrency: 4,
  }),
  /**
   * The daily summary card (PRD req. 22–23; task 5.5), sent by each user's schedule at the
   * time chosen in Settings. Writes at most one per user per local day.
   */
  dailySummary: define({
    name: "daily-summary",
    payload: userPayload,
    policy: "stately",
    defaults: { retryLimit: 3, retryDelay: 120, retryBackoff: true, expireInSeconds: 5 * 60 },
    singletonKey: ({ userId }) => userId,
  }),
  /**
   * Queue process-thread for every thread still waiting for analysis (task 5.4): after an
   * AI connection is saved, and after each sync (which also picks up threads whose jobs
   * ran out of retries). Does nothing without a working connection.
   */
  analyzePending: define({
    name: "analyze-pending",
    payload: userPayload,
    policy: "stately",
    defaults: { retryLimit: 3, retryDelay: 30, retryBackoff: true, expireInSeconds: 5 * 60 },
    singletonKey: ({ userId }) => userId,
  }),
  /**
   * Name a new custom board and pin the threads that match its goal (PRD req. 43; task
   * 9.2). "stately" + boardId: building again while it runs queues one more build.
   * Slow local models score a few hundred threads in minutes, hence the long expiry.
   */
  buildBoard: define({
    name: "build-board",
    payload: boardPayload,
    policy: "stately",
    defaults: { retryLimit: 2, retryDelay: 60, retryBackoff: true, expireInSeconds: 30 * 60 },
    singletonKey: ({ boardId }) => boardId,
  }),
  /**
   * Score one newly analyzed thread against the user's custom boards (PRD req. 45; task
   * 9.4). Queued by process-thread's handler. "stately" + threadId, like processThread.
   */
  matchThread: define({
    name: "match-thread",
    payload: threadPayload,
    policy: "stately",
    defaults: { retryLimit: 3, retryDelay: 30, retryBackoff: true, expireInSeconds: 5 * 60 },
    singletonKey: ({ threadId }) => threadId,
    localConcurrency: 2,
  }),
  /**
   * "Sugerir quadros" (PRD 0008 req. 16, D184): one AI call proposing up to three boards.
   * "exclusive" + userId: one per user at a time; a second request follows the running
   * one. No retries: the panel gives up after 30 s and the user can ask again. The long
   * expiry lets a slow local model finish; a late result shows the next time (req. 17).
   */
  suggestBoards: define({
    name: "suggest-boards",
    payload: suggestPayload,
    policy: "exclusive",
    defaults: { retryLimit: 0, expireInSeconds: 5 * 60 },
    singletonKey: ({ userId }) => userId,
  }),
  /**
   * Delete the user's email-derived data after "Desconectar Gmail" (D1; task 10.2).
   * "stately" + userId and pass: each pass queued at most once.
   */
  deleteUserData: define({
    name: "delete-user-data",
    payload: deletePayload,
    policy: "stately",
    defaults: { retryLimit: 5, retryDelay: 60, retryBackoff: true, expireInSeconds: 10 * 60 },
    singletonKey: ({ userId, pass }) => `${userId}:${pass}`,
  }),
  /**
   * The admin area's daily clean-up (PRD 0006; D136, D146, D163), for the whole app.
   * Scheduled once a day when the worker starts.
   */
  adminCleanup: define({
    name: "admin-cleanup",
    payload: noPayload,
    policy: "stately",
    defaults: { retryLimit: 3, retryDelay: 300, retryBackoff: true, expireInSeconds: 10 * 60 },
    singletonKey: () => "admin-cleanup",
  }),
} as const;

export type JobName = keyof typeof jobs;
export type JobPayload<N extends JobName> = z.infer<(typeof jobs)[N]["payload"]>;
