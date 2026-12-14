import type { Job } from "pg-boss";
import { describe, expect, it, vi } from "vitest";
import { jobs } from "./definitions";
import type { JobHandlers } from "./handlers";
import { enqueue } from "./queue";
import { registerHandlers } from "./worker";

const USER = "0193a000-0000-7000-8000-000000000001";

describe("job definitions", () => {
  it("gives every job a unique queue name", () => {
    const names = Object.values(jobs).map((job) => job.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("keeps at most one queued and one running analysis per thread", () => {
    const THREAD = "0193a000-0000-7000-8000-0000000000aa";
    expect(jobs.processThread.policy).toBe("stately");
    expect(jobs.processThread.singletonKey({ userId: USER, threadId: THREAD })).toBe(THREAD);
    expect(() => jobs.processThread.payload.parse({ userId: USER, threadId: "18c2f0" })).toThrow();
  });

  it("runs at most one first sync per user at a time", () => {
    expect(jobs.firstSync.policy).toBe("exclusive");
    expect(jobs.firstSync.singletonKey({ userId: USER })).toBe(USER);
    expect(jobs.firstSync.defaults).toMatchObject({ retryBackoff: true });
  });
});

describe("enqueue", () => {
  it("sends the job to its queue with its defaults and a per-user key", async () => {
    const send = vi.fn(async () => "job-1");
    expect(await enqueue("firstSync", { userId: USER }, { send })).toBe("job-1");
    expect(send).toHaveBeenCalledWith(
      "gmail-first-sync",
      { userId: USER },
      {
        ...jobs.firstSync.defaults,
        singletonKey: USER,
      },
    );
  });

  it("returns null when the same job is already queued or running", async () => {
    const send = vi.fn(async () => null);
    expect(await enqueue("firstSync", { userId: USER }, { send })).toBeNull();
  });

  it.each([
    ["a user id that isn't a UUID", { userId: "123" }],
    ["extra fields (payloads hold ids only)", { userId: USER, body: "Oi Ana, segue o contrato" }],
    ["no user id", {}],
  ])("rejects %s before anything is sent", async (_, payload) => {
    const send = vi.fn();
    await expect(enqueue("firstSync", payload as never, { send })).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("registerHandlers", () => {
  function fakeBoss() {
    const workers = new Map<string, (batch: Job<object>[]) => Promise<void>>();
    const options = new Map<string, { localConcurrency: number }>();
    const work = vi.fn(
      async (
        name: string,
        opts: { localConcurrency: number },
        handler: (batch: Job<object>[]) => Promise<void>,
      ) => {
        workers.set(name, handler);
        options.set(name, opts);
        return `worker-${name}`;
      },
    );
    return { boss: { work } as never, workers, options };
  }

  const job = (data: object, id = "j1") => ({ id, name: "gmail-first-sync", data }) as Job<object>;

  it("registers a worker for every queue", async () => {
    const { boss, workers } = fakeBoss();
    const handlers: JobHandlers = {
      firstSync: vi.fn(async () => {}),
      processThread: vi.fn(async () => {}),
      historySync: vi.fn(async () => {}),
      noteLifecycle: vi.fn(async () => {}),
      analyzePending: vi.fn(async () => {}),
      dailySummary: vi.fn(async () => {}),
      buildBoard: vi.fn(async () => {}),
      matchThread: vi.fn(async () => {}),
      deleteUserData: vi.fn(async () => {}),
      adminCleanup: vi.fn(async () => {}),
      suggestBoards: vi.fn(async () => {}),
    };
    const ids = await registerHandlers(boss, handlers);
    expect([...workers.keys()]).toEqual(Object.values(jobs).map((j) => j.name));
    expect(ids).toHaveLength(Object.keys(jobs).length);
  });

  it("runs analyses a few at a time and every other queue one at a time", async () => {
    const { boss, options } = fakeBoss();
    await registerHandlers(boss, {
      firstSync: vi.fn(),
      processThread: vi.fn(),
      historySync: vi.fn(),
      noteLifecycle: vi.fn(),
      analyzePending: vi.fn(),
      dailySummary: vi.fn(),
      buildBoard: vi.fn(),
      matchThread: vi.fn(),
      deleteUserData: vi.fn(),
      adminCleanup: vi.fn(),
      suggestBoards: vi.fn(),
    });
    expect(options.get("process-thread")).toEqual({ localConcurrency: 4 });
    expect(options.get("gmail-first-sync")).toEqual({ localConcurrency: 1 });
    expect(options.get("gmail-history-sync")).toEqual({ localConcurrency: 1 });
  });

  it("passes each job's validated payload to its handler", async () => {
    const { boss, workers } = fakeBoss();
    const firstSync = vi.fn(async () => {});
    await registerHandlers(boss, {
      firstSync,
      processThread: vi.fn(),
      historySync: vi.fn(),
      noteLifecycle: vi.fn(),
      analyzePending: vi.fn(),
      dailySummary: vi.fn(),
      buildBoard: vi.fn(),
      matchThread: vi.fn(),
      deleteUserData: vi.fn(),
      adminCleanup: vi.fn(),
      suggestBoards: vi.fn(),
    });

    await workers.get("gmail-first-sync")!([
      job({ userId: USER }, "a"),
      job({ userId: USER }, "b"),
    ]);
    expect(firstSync).toHaveBeenCalledTimes(2);
    expect(firstSync).toHaveBeenCalledWith({ userId: USER });
  });

  it("fails the job (so pg-boss retries) when the handler throws", async () => {
    const { boss, workers } = fakeBoss();
    await registerHandlers(boss, {
      firstSync: async () => {
        throw new Error("Gmail is down");
      },
      processThread: vi.fn(),
      historySync: vi.fn(),
      noteLifecycle: vi.fn(),
      analyzePending: vi.fn(),
      dailySummary: vi.fn(),
      buildBoard: vi.fn(),
      matchThread: vi.fn(),
      deleteUserData: vi.fn(),
      adminCleanup: vi.fn(),
      suggestBoards: vi.fn(),
    });
    await expect(workers.get("gmail-first-sync")!([job({ userId: USER })])).rejects.toThrow(
      "Gmail is down",
    );
  });

  it("runs the after-job step after every job, done or failed, without failing the job", async () => {
    const { boss, workers } = fakeBoss();
    const afterJob = vi.fn(async () => {
      throw new Error("db down");
    });
    let fail = false;
    await registerHandlers(
      boss,
      {
        firstSync: async () => {
          if (fail) throw new Error("Gmail is down");
        },
        processThread: vi.fn(),
        historySync: vi.fn(),
        noteLifecycle: vi.fn(),
        analyzePending: vi.fn(),
        dailySummary: vi.fn(),
        buildBoard: vi.fn(),
        matchThread: vi.fn(),
        deleteUserData: vi.fn(),
        adminCleanup: vi.fn(),
        suggestBoards: vi.fn(),
      },
      afterJob,
    );
    await workers.get("gmail-first-sync")!([job({ userId: USER })]);
    fail = true;
    await expect(workers.get("gmail-first-sync")!([job({ userId: USER })])).rejects.toThrow(
      "Gmail is down",
    );
    expect(afterJob).toHaveBeenCalledTimes(2);
  });

  it("validates the admin clean-up's empty payload", () => {
    expect(jobs.adminCleanup.payload.parse({})).toEqual({});
    expect(() => jobs.adminCleanup.payload.parse({ userId: USER })).toThrow();
  });

  it("fails a job whose payload is invalid, without calling the handler", async () => {
    const { boss, workers } = fakeBoss();
    const firstSync = vi.fn(async () => {});
    await registerHandlers(boss, {
      firstSync,
      processThread: vi.fn(),
      historySync: vi.fn(),
      noteLifecycle: vi.fn(),
      analyzePending: vi.fn(),
      dailySummary: vi.fn(),
      buildBoard: vi.fn(),
      matchThread: vi.fn(),
      deleteUserData: vi.fn(),
      adminCleanup: vi.fn(),
      suggestBoards: vi.fn(),
    });
    await expect(workers.get("gmail-first-sync")!([job({ userId: "nope" })])).rejects.toThrow();
    expect(firstSync).not.toHaveBeenCalled();
  });
});
