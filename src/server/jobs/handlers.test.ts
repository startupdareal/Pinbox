import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  runFirstSync: vi.fn(),
  runHistorySync: vi.fn(),
  runNoteLifecycle: vi.fn(),
  queuePendingThreads: vi.fn(),
  runDailySummary: vi.fn(),
  runProcessThread: vi.fn(),
  runMatchThread: vi.fn(),
  runDeleteUserData: vi.fn(),
  enqueue: vi.fn(),
}));
vi.mock("../gmail/first-sync", () => ({ runFirstSync: mocks.runFirstSync }));
vi.mock("../gmail/history-sync", () => ({ runHistorySync: mocks.runHistorySync }));
vi.mock("../notes/lifecycle", () => ({ runNoteLifecycle: mocks.runNoteLifecycle }));
vi.mock("./queue", () => ({ enqueue: mocks.enqueue }));
vi.mock("../analysis/process-thread", () => ({ runProcessThread: mocks.runProcessThread }));
vi.mock("../boards/match-thread", () => ({ runMatchThread: mocks.runMatchThread }));
vi.mock("../boards/build", () => ({ runBuildBoard: vi.fn() }));
vi.mock("../account/delete-data", () => ({ runDeleteUserData: mocks.runDeleteUserData }));
vi.mock("../db", () => ({ getDb: () => "db" }));
vi.mock("../analysis/daily-summary", () => ({ runDailySummary: mocks.runDailySummary }));
vi.mock("../analysis/analyze-pending", () => ({
  queuePendingThreads: mocks.queuePendingThreads,
}));

const { handlers } = await import("./handlers");
const userId = "0193a000-0000-7000-8000-000000000001";

beforeEach(() => vi.clearAllMocks());

describe("note lifecycle after sync (PRD req. 29)", () => {
  it.each([
    ["first sync done", "firstSync", mocks.runFirstSync, { status: "done" }, true],
    ["first sync skipped", "firstSync", mocks.runFirstSync, { status: "skipped" }, false],
    ["history sync done", "historySync", mocks.runHistorySync, { status: "done" }, true],
    ["history resync (D12)", "historySync", mocks.runHistorySync, { status: "resynced" }, true],
    ["history sync skipped", "historySync", mocks.runHistorySync, { status: "skipped" }, false],
  ] as const)("%s", async (_label, job, run, result, queued) => {
    run.mockResolvedValue(result);
    await handlers[job]({ userId });
    if (queued) {
      expect(mocks.enqueue).toHaveBeenCalledWith("noteLifecycle", { userId });
      // 5.4: and whatever still waits for analysis.
      expect(mocks.enqueue).toHaveBeenCalledWith("analyzePending", { userId });
    } else expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it("doesn't queue it when the sync throws (pg-boss retries the sync)", async () => {
    mocks.runHistorySync.mockRejectedValue(new Error("boom"));
    await expect(handlers.historySync({ userId })).rejects.toThrow("boom");
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it("writes the user's daily summary", async () => {
    await handlers.dailySummary({ userId });
    expect(mocks.runDailySummary).toHaveBeenCalledWith(userId);
  });

  it("queues the user's pending threads", async () => {
    await handlers.analyzePending({ userId });
    expect(mocks.queuePendingThreads).toHaveBeenCalledWith(userId);
  });

  it("runs the lifecycle for the user", async () => {
    await handlers.noteLifecycle({ userId });
    expect(mocks.runNoteLifecycle).toHaveBeenCalledWith(userId);
  });
});

describe("custom boards after analysis (PRD req. 45; task 9.4)", () => {
  const threadId = "0193a000-0000-7000-8000-0000000000aa";

  it.each([
    [{ status: "done", category: "NEEDS_REPLY", reopened: false }, true],
    [{ status: "fallback" }, true],
    [{ status: "skipped", reason: "up_to_date" }, false],
    [{ status: "skipped", reason: "no_llm" }, false],
  ] as const)("%j → match queued: %s", async (result, queued) => {
    mocks.runProcessThread.mockResolvedValue(result);
    await handlers.processThread({ userId, threadId });
    if (queued) expect(mocks.enqueue).toHaveBeenCalledWith("matchThread", { userId, threadId });
    else expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it("runs the match", async () => {
    await handlers.matchThread({ userId, threadId });
    expect(mocks.runMatchThread).toHaveBeenCalledWith(userId, threadId);
  });
});

describe("delete-user-data (D1; task 10.2)", () => {
  it("runs the deletion for the user, on either pass", async () => {
    await handlers.deleteUserData({ userId, pass: 2 });
    expect(mocks.runDeleteUserData).toHaveBeenCalledWith({ db: "db" }, userId);
  });
});
