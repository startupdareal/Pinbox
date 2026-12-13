import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, resetTestDb } from "./test-db";

// Tasks 1.1 and 2.1 of tasks-0006: the admin tables (PRD 0006 req. 1, 3, 5, 6; D131, D161).

const db = createTestDb();
let userId: string;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "ana@pinbox.example" } })).id;
});
afterAll(() => db.$disconnect());

describe("StaffMember", () => {
  it("is one row per user, with a role", async () => {
    await db.staffMember.create({ data: { userId, role: "ADMIN", createdBy: "cli" } });
    await expect(
      db.staffMember.create({ data: { userId, role: "SUPPORT", createdBy: "cli" } }),
    ).rejects.toThrow();
  });

  it("goes with its user", async () => {
    await db.staffMember.create({ data: { userId, role: "SUPPORT", createdBy: "cli" } });
    await db.user.delete({ where: { id: userId } });
    expect(await db.staffMember.count()).toBe(0);
  });
});

describe("AdminAccessLog", () => {
  it("outlives both the staff member and the user it looked at (D161)", async () => {
    const target = await db.user.create({ data: { email: "marina@exemplo.com.br" } });
    await db.adminAccessLog.create({
      data: {
        staffUserId: userId,
        action: "DELETE_USER",
        targetUserId: target.id,
        ip: "203.0.113.0",
      },
    });
    await db.user.deleteMany();
    expect(
      await db.adminAccessLog.findMany({ select: { action: true, targetUserId: true } }),
    ).toEqual([{ action: "DELETE_USER", targetUserId: target.id }]);
  });

  it("is emptied by resetTestDb", async () => {
    await db.adminAccessLog.create({ data: { staffUserId: userId, action: "VIEW_KPIS" } });
    await resetTestDb(db);
    expect(await db.adminAccessLog.count()).toBe(0);
  });
});
