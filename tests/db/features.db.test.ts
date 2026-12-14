import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { featuresFor, setFeature } from "@/server/account/features";
import { createTestDb, resetTestDb } from "./test-db";

// Tasks 1.1–1.2 of tasks-0010: the user_features table and getFeatures (PRD 0010 §4.1).

const db = createTestDb();
let userId: string;
const staffMemberId = "0193b4b0-0000-7000-8000-000000000001";

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "rafael@exemplo.com" } })).id;
});
afterAll(() => db.$disconnect());

describe("featuresFor", () => {
  it("is all on for a user with no rows (D233)", async () => {
    expect(await featuresFor(db, userId)).toEqual({ followUpNudge: true, boardSuggestions: true });
  });

  it("reads one feature off, then both, then one back on", async () => {
    await setFeature(db, { userId, feature: "FOLLOW_UP_NUDGE", enabled: false, staffMemberId });
    expect(await featuresFor(db, userId)).toEqual({ followUpNudge: false, boardSuggestions: true });

    await setFeature(db, { userId, feature: "BOARD_SUGGESTIONS", enabled: false, staffMemberId });
    expect(await featuresFor(db, userId)).toEqual({
      followUpNudge: false,
      boardSuggestions: false,
    });

    await setFeature(db, { userId, feature: "FOLLOW_UP_NUDGE", enabled: true, staffMemberId });
    expect(await featuresFor(db, userId)).toEqual({ followUpNudge: true, boardSuggestions: false });
  });

  it("ignores other users' rows", async () => {
    const other = await db.user.create({ data: { email: "camila@exemplo.org" } });
    await setFeature(db, {
      userId: other.id,
      feature: "BOARD_SUGGESTIONS",
      enabled: false,
      staffMemberId,
    });
    expect(await featuresFor(db, userId)).toEqual({ followUpNudge: true, boardSuggestions: true });
  });
});

describe("setFeature", () => {
  it("keeps the row when turned back on, with who and when (D233, D246)", async () => {
    const off = new Date("2026-12-14T12:00:00Z");
    const on = new Date("2026-12-15T09:30:00Z");
    await setFeature(db, {
      userId,
      feature: "FOLLOW_UP_NUDGE",
      enabled: false,
      staffMemberId,
      now: off,
    });
    const other = "0193b4b0-0000-7000-8000-000000000002";
    await setFeature(db, {
      userId,
      feature: "FOLLOW_UP_NUDGE",
      enabled: true,
      staffMemberId: other,
      now: on,
    });
    expect(
      await db.userFeature.findMany({
        select: { feature: true, enabled: true, changedByStaffId: true, changedAt: true },
      }),
    ).toEqual([
      { feature: "FOLLOW_UP_NUDGE", enabled: true, changedByStaffId: other, changedAt: on },
    ]);
  });

  it("goes with its user, and is one row per user and feature", async () => {
    await setFeature(db, { userId, feature: "FOLLOW_UP_NUDGE", enabled: false, staffMemberId });
    await expect(
      db.userFeature.create({
        data: {
          userId,
          feature: "FOLLOW_UP_NUDGE",
          enabled: true,
          changedByStaffId: staffMemberId,
        },
      }),
    ).rejects.toThrow();
    await db.user.delete({ where: { id: userId } });
    expect(await db.userFeature.count()).toBe(0);
  });
});

describe("AdminAccessLog.detail", () => {
  it("stores the SET_FEATURE detail, and is null for other actions", async () => {
    await db.adminAccessLog.create({
      data: {
        staffUserId: userId,
        action: "SET_FEATURE",
        targetUserId: userId,
        detail: "FOLLOW_UP_NUDGE=off",
      },
    });
    await db.adminAccessLog.create({ data: { staffUserId: userId, action: "VIEW_KPIS" } });
    expect(
      await db.adminAccessLog.findMany({
        select: { action: true, detail: true },
        orderBy: { id: "asc" },
      }),
    ).toEqual([
      { action: "SET_FEATURE", detail: "FOLLOW_UP_NUDGE=off" },
      { action: "VIEW_KPIS", detail: null },
    ]);
  });
});
