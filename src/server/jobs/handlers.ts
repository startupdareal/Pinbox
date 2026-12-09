// What the worker does for each job. One handler per entry in `jobs`.

import { log } from "../log";
import type { JobName, JobPayload } from "./definitions";

export type JobHandler<N extends JobName> = (payload: JobPayload<N>) => Promise<void>;
export type JobHandlers = { [N in JobName]: JobHandler<N> };

export const handlers: JobHandlers = {
  // Stub until task 4.4 implements the 30-day import.
  async firstSync({ userId }) {
    log.info("first sync requested (import arrives in task 4.4)", {
      job: "gmail-first-sync",
      userId,
    });
  },
};
