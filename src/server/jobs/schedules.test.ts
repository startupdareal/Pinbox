import { describe, expect, it, vi } from "vitest";
import { jobs } from "./definitions";
import {
  minuteFor,
  reconcileSyncSchedules,
  scheduleHistorySync,
  syncCron,
  lifecycleCron,
  summaryCron,
  rescheduleUser,
  scheduleUserJobs,
  unscheduleUserJobs,
  type ScheduleDeps,
} from "./schedules";

const A = "0193a000-0000-7000-8000-000000000001";
const B = "0193a000-0000-7000-8000-000000000002";

function fakeDeps(
  options: {
    settings?: {
      syncFrequency: "EVERY_15_MIN" | "HOURLY" | "TWICE_DAILY";
      timeZone: string;
      dailySummaryTime?: string;
    } | null;
    accounts?: string[];
    existing?: string[];
    rejectTimeZone?: boolean;
  } = {},
) {
  const schedule = vi.fn(
    async (_name: string, _cron: string, _data?: object | null, opts?: { tz?: string }) => {
      if (options.rejectTimeZone && opts?.tz !== "America/Sao_Paulo") throw new Error("bad tz");
    },
  );
  const unschedule = vi.fn(async () => {});
  // The same keys on every queue asked about.
  const getSchedules = vi.fn(async (name?: string) =>
    (options.existing ?? []).map((key) => ({ name, key })),
  );
  const deps = {
    db: {
      settings: { findUnique: vi.fn(async () => options.settings ?? null) },
      googleAccount: {
        findMany: vi.fn(async () => (options.accounts ?? []).map((userId) => ({ userId }))),
      },
    },
    boss: { schedule, unschedule, getSchedules },
  } as unknown as ScheduleDeps;
  return { deps, schedule, unschedule };
}

describe("summaryCron (PRD req. 23)", () => {
  it.each([
    ["07:00", "0 7 * * *"],
    ["08:00", "0 8 * * *"],
    ["09:30", "30 9 * * *"],
    ["18:00", "0 18 * * *"],
    [null, "0 8 * * *"],
    ["25:00", "0 8 * * *"],
    ["8h", "0 8 * * *"],
  ])("%s → %s", (time, cron) => {
    expect(summaryCron(time)).toBe(cron);
  });
});

describe("syncCron", () => {
  it("spreads users over the hour with a stable minute", () => {
    expect(minuteFor(A)).toBe(minuteFor(A));
    const minutes = new Set(
      Array.from({ length: 200 }, (_, i) =>
        minuteFor(`0193a000-0000-7000-8000-${String(i).padStart(12, "0")}`),
      ),
    );
    expect(minutes.size).toBeGreaterThan(40);
    for (const m of minutes) expect(m).toBeGreaterThanOrEqual(0);
    for (const m of minutes) expect(m).toBeLessThan(60);
  });

  it.each([
    ["EVERY_15_MIN", /^(\d+),(\d+),(\d+),(\d+) \* \* \* \*$/],
    ["HOURLY", /^(\d+) \* \* \* \*$/],
    ["TWICE_DAILY", /^(\d+) 6,17 \* \* \*$/],
  ] as const)("%s", (frequency, pattern) => {
    const cron = syncCron(frequency, A);
    expect(cron).toMatch(pattern);
    if (frequency === "EVERY_15_MIN") {
      const [first, ...rest] = cron.split(" ")[0].split(",").map(Number);
      expect(first).toBeLessThan(15);
      expect(rest).toEqual([first + 15, first + 30, first + 45]);
    }
  });
});

describe("scheduleHistorySync", () => {
  it("schedules one sync per user from their frequency and time zone", async () => {
    const { deps, schedule } = fakeDeps({
      settings: { syncFrequency: "TWICE_DAILY", timeZone: "Europe/Lisbon" },
    });
    const cron = await scheduleHistorySync(A, deps);
    expect(cron).toBe(syncCron("TWICE_DAILY", A));
    expect(schedule).toHaveBeenCalledWith(
      "gmail-history-sync",
      cron,
      { userId: A },
      expect.objectContaining({
        key: A,
        singletonKey: A,
        tz: "Europe/Lisbon",
        missed: "once",
        retryLimit: jobs.historySync.defaults.retryLimit,
      }),
    );
  });

  it("uses hourly in São Paulo time when there are no settings", async () => {
    const { deps, schedule } = fakeDeps({ settings: null });
    await scheduleHistorySync(A, deps);
    expect(schedule).toHaveBeenCalledWith(
      "gmail-history-sync",
      syncCron("HOURLY", A),
      { userId: A },
      expect.objectContaining({ tz: "America/Sao_Paulo" }),
    );
  });

  it("falls back to the default time zone when pg-boss rejects the user's", async () => {
    const { deps, schedule } = fakeDeps({
      settings: { syncFrequency: "HOURLY", timeZone: "Mars/Olympus" },
      rejectTimeZone: true,
    });
    await scheduleHistorySync(A, deps);
    expect(schedule).toHaveBeenCalledTimes(2);
    expect(schedule.mock.calls[1][3]).toMatchObject({ tz: "America/Sao_Paulo" });
  });

  it("schedules the daily note lifecycle just after the user's midnight", async () => {
    const { deps, schedule } = fakeDeps({
      settings: { syncFrequency: "HOURLY", timeZone: "Europe/Lisbon" },
    });
    await scheduleUserJobs(A, deps);
    expect(lifecycleCron(A)).toMatch(/^([0-9]|[12][0-9]) 0 \* \* \*$/);
    expect(schedule).toHaveBeenCalledWith(
      "note-lifecycle",
      lifecycleCron(A),
      { userId: A },
      expect.objectContaining({ key: A, tz: "Europe/Lisbon", missed: "once" }),
    );
    expect(schedule).toHaveBeenCalledWith(
      "gmail-history-sync",
      syncCron("HOURLY", A),
      { userId: A },
      expect.anything(),
    );
  });

  it("unschedules every job of a user", async () => {
    const { deps, unschedule } = fakeDeps();
    await unscheduleUserJobs(A, deps);
    expect(unschedule).toHaveBeenCalledWith("gmail-history-sync", A);
    expect(unschedule).toHaveBeenCalledWith("note-lifecycle", A);
    expect(unschedule).toHaveBeenCalledWith("daily-summary", A);
  });

  it("schedules the daily summary at the Settings time, in the user's time zone", async () => {
    const { deps, schedule } = fakeDeps({
      settings: { syncFrequency: "HOURLY", timeZone: "Europe/Lisbon", dailySummaryTime: "18:00" },
    });
    await scheduleUserJobs(A, deps);
    expect(schedule).toHaveBeenCalledWith(
      "daily-summary",
      "0 18 * * *",
      { userId: A },
      expect.objectContaining({ key: A, tz: "Europe/Lisbon", missed: "once" }),
    );
  });
});

describe("reconcileSyncSchedules", () => {
  it("schedules every synced active account and removes schedules nobody should have", async () => {
    const { deps, schedule, unschedule } = fakeDeps({ accounts: [A], existing: [A, B] });
    await expect(reconcileSyncSchedules(deps)).resolves.toEqual({ scheduled: 1, removed: 3 });
    expect(schedule).toHaveBeenCalledWith(
      "gmail-history-sync",
      expect.any(String),
      { userId: A },
      expect.anything(),
    );
    expect(unschedule).toHaveBeenCalledWith("gmail-history-sync", B);
    expect(unschedule).toHaveBeenCalledWith("note-lifecycle", B);
    expect(unschedule).toHaveBeenCalledWith("daily-summary", B);
    expect(unschedule).not.toHaveBeenCalledWith("gmail-history-sync", A);
  });

  it("asks only for active accounts whose first sync is done", async () => {
    const { deps } = fakeDeps();
    await reconcileSyncSchedules(deps);
    expect(deps.db.googleAccount.findMany).toHaveBeenCalledWith({
      where: { status: "ACTIVE", firstSyncCompletedAt: { not: null } },
      select: { userId: true },
    });
  });
});

describe("rescheduleUser (task 10.4)", () => {
  function withAccount(account: { status: string; firstSyncCompletedAt: Date | null } | null) {
    const made = fakeDeps({
      settings: {
        syncFrequency: "TWICE_DAILY",
        timeZone: "America/Manaus",
        dailySummaryTime: "18:00",
      },
    });
    (made.deps.db.googleAccount as unknown as { findUnique: unknown }).findUnique = vi.fn(
      async () => account,
    );
    return made;
  }

  it("rebuilds the schedules from the new Settings for an active, imported account", async () => {
    const { deps, schedule } = withAccount({ status: "ACTIVE", firstSyncCompletedAt: new Date() });
    await expect(rescheduleUser(A, deps)).resolves.toBe(true);
    const byJob = Object.fromEntries(
      schedule.mock.calls.map(([name, cron, , opts]) => [name, { cron, tz: opts?.tz }]),
    );
    expect(byJob[jobs.historySync.name]).toEqual({
      cron: syncCron("TWICE_DAILY", A),
      tz: "America/Manaus",
    });
    expect(byJob[jobs.dailySummary.name]).toEqual({ cron: "0 18 * * *", tz: "America/Manaus" });
    expect(byJob[jobs.noteLifecycle.name]?.tz).toBe("America/Manaus");
  });

  it.each([
    ["no account", null],
    ["a disconnected account", { status: "DISCONNECTED", firstSyncCompletedAt: new Date() }],
    [
      "an account needing reconnect",
      { status: "NEEDS_RECONNECT", firstSyncCompletedAt: new Date() },
    ],
    ["an import still running", { status: "ACTIVE", firstSyncCompletedAt: null }],
  ])("schedules nothing for %s", async (_label, account) => {
    const { deps, schedule } = withAccount(account);
    await expect(rescheduleUser(A, deps)).resolves.toBe(false);
    expect(schedule).not.toHaveBeenCalled();
  });
});
