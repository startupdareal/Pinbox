import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { logAccess, withAccessLog } from "@/server/admin/access-log";
import { createTestDb, resetTestDb } from "./test-db";

// Task 1.3 of tasks-0006: the access log (PRD 0006 req. 3, D161).

const db = createTestDb();
const staffUserId = "0193a000-0000-7000-8000-000000000001";
const targetUserId = "0193a000-0000-7000-8000-000000000002";

beforeEach(() => resetTestDb(db));
afterAll(() => db.$disconnect());

describe("logAccess", () => {
  it("stores the action, the target and a truncated IP", async () => {
    await logAccess(db, { staffUserId, action: "VIEW_USER", targetUserId, ip: "203.0.113.57" });
    expect(
      await db.adminAccessLog.findMany({
        select: { staffUserId: true, action: true, targetUserId: true, ip: true },
      }),
    ).toEqual([{ staffUserId, action: "VIEW_USER", targetUserId, ip: "203.0.113.0" }]);
  });

  it("stores no target and no IP when there are none", async () => {
    await logAccess(db, { staffUserId, action: "SEARCH_USERS" });
    expect(await db.adminAccessLog.findFirst({ select: { targetUserId: true, ip: true } })).toEqual(
      { targetUserId: null, ip: null },
    );
  });
});

describe("withAccessLog", () => {
  it("writes the row before the data is loaded", async () => {
    const result = await withAccessLog(db, { staffUserId, action: "VIEW_KPIS" }, async () => {
      expect(await db.adminAccessLog.count({ where: { action: "VIEW_KPIS" } })).toBe(1);
      return "data";
    });
    expect(result).toBe("data");
  });

  it("loads nothing when the row can't be written", async () => {
    let loaded = false;
    await expect(
      withAccessLog(db, { staffUserId: "not-a-uuid", action: "VIEW_KPIS" }, async () => {
        loaded = true;
      }),
    ).rejects.toThrow();
    expect(loaded).toBe(false);
  });
});
