// What the worker does for each job. One handler per entry in `jobs`.

import { runFirstSync } from "../gmail/first-sync";
import { runHistorySync } from "../gmail/history-sync";
import { log } from "../log";
import { runNoteLifecycle } from "../notes/lifecycle";
import { enqueue } from "./queue";
import type { JobName, JobPayload } from "./definitions";

export type JobHandler<N extends JobName> = (payload: JobPayload<N>) => Promise<void>;
export type JobHandlers = { [N in JobName]: JobHandler<N> };

export const handlers: JobHandlers = {
  async firstSync({ userId }) {
    const result = await runFirstSync(userId);
    if (result.status === "done") await enqueue("noteLifecycle", { userId });
  },
  async historySync({ userId }) {
    const result = await runHistorySync(userId);
    if (result.status !== "skipped") await enqueue("noteLifecycle", { userId });
  },
  async noteLifecycle({ userId }) {
    await runNoteLifecycle(userId);
  },
  // Stub until task 5.3 analyzes the thread and writes its note.
  async processThread({ userId, threadId }) {
    log.info("thread queued for analysis (analysis arrives in task 5.3)", {
      job: "process-thread",
      userId,
      threadId,
    });
  },
};
