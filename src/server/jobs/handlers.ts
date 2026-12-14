// What the worker does for each job. One handler per entry in `jobs`.

import { queuePendingThreads } from "../analysis/analyze-pending";
import { runDailySummary } from "../analysis/daily-summary";
import { runProcessThread } from "../analysis/process-thread";
import { runFirstSync } from "../gmail/first-sync";
import { runHistorySync } from "../gmail/history-sync";
import { runDeleteUserData } from "../account/delete-data";
import { runBuildBoard } from "../boards/build";
import { runMatchThread } from "../boards/match-thread";
import { expireShownSuggestions, runSuggestBoards } from "../boards/suggest";
import { runNoteLifecycle } from "../notes/lifecycle";
import { getDb } from "../db";
import { runAdminCleanup } from "../admin/cleanup";
import { log } from "../log";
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
  async adminCleanup() {
    const counts = await runAdminCleanup(getDb());
    // PRD 0008 req. 24: shown suggestions expire after 7 days.
    const suggestionsExpired = await expireShownSuggestions(getDb());
    log.info("admin clean-up done", { module: "admin-cleanup", ...counts, suggestionsExpired });
  },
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
    const result = await runProcessThread(userId, threadId);
    // A new or changed note: match it against the custom boards (9.4). A thread sync
    // removed (D20) loses its pins with it (cascade).
    if (result.status === "done" || result.status === "fallback") {
      await enqueue("matchThread", { userId, threadId });
    }
    // D106: a Precisa responder note whose reply waited for this analysis expires now (D11).
    if (result.status === "done" && result.category === "NEEDS_REPLY") {
      await enqueue("noteLifecycle", { userId });
    }
  },
  async matchThread({ userId, threadId }) {
    await runMatchThread(userId, threadId);
  },
  async buildBoard({ userId, boardId }) {
    await runBuildBoard(userId, boardId);
  },
  async suggestBoards({ userId, batchId }) {
    await runSuggestBoards(userId, batchId);
  },
  async deleteUserData({ userId }) {
    await runDeleteUserData({ db: getDb() }, userId);
  },
};
