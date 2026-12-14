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

  it("deletes nothing: post-its, follow-ups and suggestions stay (req. 8)", async () => {
    const at = new Date("2026-12-10T12:00:00Z");
    const thread = await db.thread.create({
      data: {
        userId,
        gmailThreadId: "g1",
        subject: "s",
        messageCount: 1,
        firstMessageAt: at,
        lastMessageAt: at,
      },
    });
    const note = await db.note.create({
      data: {
        userId,
        threadId: thread.id,
        llmCategory: "AWAITING_REPLY",
        category: "AWAITING_REPLY",
        status: "OPEN",
        title: "t",
        summary: "s",
        sortAt: at,
      },
    });
    await db.followUp.create({
      data: {
        userId,
        noteId: note.id,
        threadId: thread.id,
        sentAt: at,
        waitFor: "w",
        recipientEmail: "r@exemplo.com",
        dueAt: at,
      },
    });
    await db.boardSuggestion.create({
      data: {
        userId,
        batchId: "0193c0de-0000-7000-8000-000000000009",
        position: 1,
        name: "Tema",
        goal: "Acompanhar o tema de perto",
        about: "Sobre o tema",
        noteCount: 2,
        promptVersion: "board-suggest.v1",
      },
    });
    const counts = async () => ({
      notes: await db.note.count({ where: { userId } }),
      followUps: await db.followUp.count({ where: { userId } }),
      suggestions: await db.boardSuggestion.count({ where: { userId } }),
    });
    const before = await counts();
    expect(before).toEqual({ notes: 1, followUps: 1, suggestions: 1 });

    for (const feature of ["FOLLOW_UP_NUDGE", "BOARD_SUGGESTIONS"] as const) {
      await setFeature(db, { userId, feature, enabled: false, staffMemberId });
    }
    expect(await counts()).toEqual(before);
    for (const feature of ["FOLLOW_UP_NUDGE", "BOARD_SUGGESTIONS"] as const) {
      await setFeature(db, { userId, feature, enabled: true, staffMemberId });
    }
    expect(await counts()).toEqual(before);
  });
});
