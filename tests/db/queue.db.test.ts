import type { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jobs } from "@/server/jobs/definitions";
import { enqueue, startBoss } from "@/server/jobs/queue";
import { registerHandlers } from "@/server/jobs/worker";
import { TEST_DATABASE_URL } from "./test-db";

const USER = "0193a000-0000-7000-8000-0000000000aa";
let boss: PgBoss;

beforeAll(async () => {
  boss = await startBoss(TEST_DATABASE_URL);
  await boss.deleteAllJobs(jobs.firstSync.name);
});

afterAll(async () => {
  await boss.stop({ graceful: false });
});

describe("pg-boss on Postgres", () => {
  it("allows only one first sync per user at a time", async () => {
    const first = await enqueue("firstSync", { userId: USER }, boss);
    const second = await enqueue("firstSync", { userId: USER }, boss);
    const otherUser = await enqueue(
      "firstSync",
      { userId: "0193a000-0000-7000-8000-0000000000bb" },
      boss,
    );

    expect(first).toEqual(expect.any(String));
    expect(second).toBeNull();
    expect(otherUser).toEqual(expect.any(String));
    await boss.deleteAllJobs(jobs.firstSync.name);
  });

  it("runs a queued job through the registered handler", async () => {
    const seen: string[] = [];
    const done = new Promise<void>((resolve) => {
      void registerHandlers(boss, {
        firstSync: async ({ userId }) => {
          seen.push(userId);
          resolve();
        },
        processThread: async () => {},
        historySync: async () => {},
        noteLifecycle: async () => {},
        analyzePending: async () => {},
        dailySummary: async () => {},
        buildBoard: async () => {},
        matchThread: async () => {},
        deleteUserData: async () => {},
        adminCleanup: async () => {},
        suggestBoards: async () => {},
      });
    });

    await enqueue("firstSync", { userId: USER }, boss);
    await done;
    expect(seen).toEqual([USER]);
  }, 30_000);
});
