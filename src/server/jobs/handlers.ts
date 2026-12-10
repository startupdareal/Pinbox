// What the worker does for each job. One handler per entry in `jobs`.

import { queuePendingThreads } from "../analysis/analyze-pending";
import { runDailySummary } from "../analysis/daily-summary";
import { runProcessThread } from "../analysis/process-thread";
import { runFirstSync } from "../gmail/first-sync";
import { runHistorySync } from "../gmail/history-sync";
import { runNoteLifecycle } from "../notes/lifecycle";
import { enqueue } from "./queue";
import type { JobName, JobPayload } from "./definitions";

export type JobHandler<N extends JobName> = (payload: JobPayload<N>) => Promise<void>;
export type JobHandlers = { [N in JobName]: JobHandler<N> };

/** After a finished sync: retire stale notes (4.6) and analyze what still waits (5.4). */
async function afterSync(userId: string) {
  await enqueue("noteLifecycle", { userId });
  await enqueue("analyzePending", { userId });
}

export const handlers: JobHandlers = {
  async firstSync({ userId }) {
    const result = await runFirstSync(userId);
    if (result.status === "done") await afterSync(userId);
  },
  async historySync({ userId }) {
    const result = await runHistorySync(userId);
    if (result.status !== "skipped") await afterSync(userId);
  },
  async dailySummary({ userId }) {
    await runDailySummary(userId);
  },
  async analyzePending({ userId }) {
    await queuePendingThreads(userId);
  },
  async noteLifecycle({ userId }) {
    await runNoteLifecycle(userId);
  },
  async processThread({ userId, threadId }) {
    await runProcessThread(userId, threadId);
  },
};
