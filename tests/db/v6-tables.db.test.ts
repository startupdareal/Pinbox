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

describe("UserActivityDay", () => {
  it("is one row per user and day, and goes with the user", async () => {
    const day = new Date("2026-12-13");
    await db.userActivityDay.create({ data: { userId, day } });
    await expect(db.userActivityDay.create({ data: { userId, day } })).rejects.toThrow();
    await db.userActivityDay.create({ data: { userId, day: new Date("2026-12-14") } });
    await db.user.delete({ where: { id: userId } });
    expect(await db.userActivityDay.count()).toBe(0);
  });
});

describe("FunnelEvent", () => {
  it("writes the three server events once per user, and the others freely", async () => {
    await db.funnelEvent.create({ data: { name: "CONSENT_GRANTED", userId } });
    await expect(
      db.funnelEvent.create({ data: { name: "CONSENT_GRANTED", userId } }),
    ).rejects.toThrow();
    await db.funnelEvent.create({ data: { name: "FIRST_BOARD_SEEN", userId } });
    await db.funnelEvent.create({ data: { name: "LANDING_VIEW", sessionId: "s1", userId } });
    await db.funnelEvent.create({ data: { name: "LANDING_VIEW", sessionId: "s1", userId } });
    await db.funnelEvent.create({ data: { name: "VIDEO_PLAY", sessionId: "s2" } });
    expect(await db.funnelEvent.count()).toBe(5);
  });

  it("outlives a deleted user, without the user", async () => {
    await db.funnelEvent.create({ data: { name: "CONSENT_GRANTED", userId, sessionId: "s1" } });
    await db.user.delete({ where: { id: userId } });
    expect(await db.funnelEvent.findMany({ select: { name: true, userId: true } })).toEqual([
      { name: "CONSENT_GRANTED", userId: null },
    ]);
  });
});

describe("GoogleGrant", () => {
  it("is unique by hash and has no link to users (D131)", async () => {
    await db.googleGrant.create({ data: { subHash: "a".repeat(64) } });
    await expect(db.googleGrant.create({ data: { subHash: "a".repeat(64) } })).rejects.toThrow();
    await db.user.deleteMany();
    expect(await db.googleGrant.count()).toBe(1);
  });
});

describe("GmailApiMinute", () => {
  it("is one row per user and minute, and goes with the user", async () => {
    const minute = new Date("2026-12-13T10:05:00Z");
    await db.gmailApiMinute.create({ data: { userId, minute, calls: 3, errors: 0, units: 75 } });
    await expect(
      db.gmailApiMinute.create({ data: { userId, minute, calls: 1, errors: 1, units: 25 } }),
    ).rejects.toThrow();
    await db.user.delete({ where: { id: userId } });
    expect(await db.gmailApiMinute.count()).toBe(0);
  });
});

describe("new columns", () => {
  it("start empty", async () => {
    expect(
      await db.user.findUnique({ where: { id: userId }, select: { lastSeenAt: true } }),
    ).toEqual({ lastSeenAt: null });
  });
});
