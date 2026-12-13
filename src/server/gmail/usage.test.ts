import { afterEach, describe, expect, it, vi } from "vitest";
import { countGmailCall, FLUSH_AFTER_MS, pendingGmailUsage, resetGmailUsage } from "./usage";

afterEach(() => {
  resetGmailUsage();
  vi.useRealTimers();
});

describe("countGmailCall (PRD 0006, D146)", () => {
  it("adds calls, errors and units per user and minute", () => {
    resetGmailUsage();
    const at = new Date("2026-12-14T15:00:10Z");
    countGmailCall("u1", 5, true, at);
    countGmailCall("u1", 5, false, new Date("2026-12-14T15:00:50Z"));
    countGmailCall("u1", 1, true, new Date("2026-12-14T15:01:00Z"));
    countGmailCall("u2", 100, true, at);
    expect(pendingGmailUsage()).toEqual([
      {
        userId: "u1",
        minute: new Date("2026-12-14T15:00:00Z"),
        counts: { calls: 2, errors: 1, units: 10 },
      },
      {
        userId: "u1",
        minute: new Date("2026-12-14T15:01:00Z"),
        counts: { calls: 1, errors: 0, units: 1 },
      },
      {
        userId: "u2",
        minute: new Date("2026-12-14T15:00:00Z"),
        counts: { calls: 1, errors: 0, units: 100 },
      },
    ]);
  });

  it("flushes once, a minute after the first count", async () => {
    vi.useFakeTimers();
    const flush = vi.fn(async () => {});
    resetGmailUsage(flush);
    countGmailCall("u1", 5, true);
    countGmailCall("u1", 5, true);
    await vi.advanceTimersByTimeAsync(FLUSH_AFTER_MS - 1);
    expect(flush).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(flush).toHaveBeenCalledTimes(1);
  });
});
