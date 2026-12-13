import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { runAdminCleanup } from "@/server/admin/cleanup";
import { saveGoogleAccount } from "@/server/auth/adapter";
import { createSecretBox } from "@/server/crypto/encryption";
import { createStaticKeyProvider } from "@/server/crypto/key-provider";
import {
  countGmailCall,
  flushGmailUsage,
  pendingGmailUsage,
  resetGmailUsage,
} from "@/server/gmail/usage";
import { createTestDb, resetTestDb } from "./test-db";

// Task 2.5 of tasks-0006: the operations data (PRD 0006 req. 20; D131, D146, D163).

const db = createTestDb();
const box = createSecretBox(
  createStaticKeyProvider([{ id: "k1", key: Buffer.alloc(32, 9) }], "k1"),
);
let userId: string;

beforeEach(async () => {
  await resetTestDb(db);
  resetGmailUsage();
  userId = (await db.user.create({ data: { email: "marina@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

const google = {
  provider: "google",
  providerAccountId: "sub-1",
  refresh_token: "r",
  access_token: "a",
  expires_at: 2_000_000_000,
  scope: "openid",
};

describe("GoogleAccount.statusChangedAt", () => {
  it("is set when the account is created and moves only when the status changes", async () => {
    await saveGoogleAccount(db, box, userId, google);
    const first = (await db.googleAccount.findUniqueOrThrow({ where: { userId } }))
      .statusChangedAt!;
    expect(first).toBeInstanceOf(Date);

    await saveGoogleAccount(db, box, userId, google); // ACTIVE again: no change
    expect(
      (await db.googleAccount.findUniqueOrThrow({ where: { userId } })).statusChangedAt,
    ).toEqual(first);

    const old = new Date("2026-11-01T12:00:00Z");
    await db.googleAccount.update({
      where: { userId },
      data: { status: "NEEDS_RECONNECT", statusChangedAt: old },
    });
    await saveGoogleAccount(db, box, userId, google); // reconnected
    const after = await db.googleAccount.findUniqueOrThrow({ where: { userId } });
    expect(after.status).toBe("ACTIVE");
    expect(after.statusChangedAt!.getTime()).toBeGreaterThan(old.getTime());
  });
});

describe("flushGmailUsage (D146)", () => {
  it("adds each flush to the user-minute row", async () => {
    const at = new Date("2026-12-14T15:00:10Z");
    countGmailCall(userId, 5, true, at);
    countGmailCall(userId, 5, false, at);
    await flushGmailUsage(db);
    countGmailCall(userId, 10, true, at);
    await flushGmailUsage(db);
    expect(
      await db.gmailApiMinute.findMany({
        select: { minute: true, calls: true, errors: true, units: true },
      }),
    ).toEqual([{ minute: new Date("2026-12-14T15:00:00Z"), calls: 3, errors: 1, units: 20 }]);
    expect(pendingGmailUsage()).toEqual([]);
  });

  it("drops the counts of a deleted user and keeps the rest", async () => {
    countGmailCall("0193a000-0000-7000-8000-0000000000ff", 5, true);
    countGmailCall(userId, 5, true);
    await flushGmailUsage(db);
    expect(await db.gmailApiMinute.count()).toBe(1);
    expect(pendingGmailUsage()).toEqual([]);
  });
});

describe("runAdminCleanup (D136, D146, D163)", () => {
  it("deletes old access-log rows, old anonymous funnel events and old Gmail counts", async () => {
    const now = new Date("2026-12-14T06:30:00Z");
    const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
    await db.adminAccessLog.createMany({
      data: [
        { staffUserId: userId, action: "VIEW_KPIS", at: daysAgo(731) },
        { staffUserId: userId, action: "VIEW_KPIS", at: daysAgo(700) },
      ],
    });
    await db.funnelEvent.createMany({
      data: [
        { name: "LANDING_VIEW", at: daysAgo(400) },
        { name: "LANDING_VIEW", at: daysAgo(380) },
        { name: "CONSENT_GRANTED", userId, at: daysAgo(400) },
      ],
    });
    await db.gmailApiMinute.createMany({
      data: [
        { userId, minute: daysAgo(8), calls: 1, errors: 0, units: 5 },
        { userId, minute: daysAgo(6), calls: 1, errors: 0, units: 5 },
      ],
    });
    expect(await runAdminCleanup(db, now)).toEqual({
      accessLog: 1,
      funnelEvents: 1,
      gmailMinutes: 1,
    });
    expect(await db.adminAccessLog.count()).toBe(1);
    expect((await db.funnelEvent.findMany({ select: { userId: true } })).length).toBe(2);
    expect(await db.gmailApiMinute.count()).toBe(1);
  });
});
