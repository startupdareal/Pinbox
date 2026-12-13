import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { backfillFunnel } from "@/server/funnel/backfill";
import {
  grantKey,
  hashGoogleSub,
  linkFunnelSession,
  recordFirstBoardSeen,
  recordGoogleConsent,
  recordOnce,
  resetFirstBoardMemory,
} from "@/server/funnel/server-events";
import { createTestDb, resetTestDb } from "./test-db";

// Task 2.4 of tasks-0006: the server's funnel events and the Google grants (PRD 0006 req. 6,
// 20; D131, D133, D134).

const db = createTestDb();
const key = grantKey({ ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64") });
const SESSION = "5b0f9e8a-3c2d-4e1f-9a8b-7c6d5e4f3a2b";
let userId: string;

beforeEach(async () => {
  await resetTestDb(db);
  resetFirstBoardMemory();
  userId = (await db.user.create({ data: { email: "marina@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

const events = () =>
  db.funnelEvent.findMany({
    orderBy: { at: "asc" },
    select: { name: true, userId: true, sessionId: true },
  });

describe("grantKey and hashGoogleSub", () => {
  it("uses GOOGLE_GRANT_SALT when set, else a key derived from ENCRYPTION_KEY", () => {
    const derived = hashGoogleSub(key, "1234567890");
    expect(derived).toMatch(/^[0-9a-f]{64}$/);
    expect(derived).not.toContain("1234567890");
    expect(
      hashGoogleSub(
        grantKey({ ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64") }),
        "1234567890",
      ),
    ).toBe(derived);
    const salted = grantKey({ ENCRYPTION_KEY: "", GOOGLE_GRANT_SALT: "s".repeat(32) });
    expect(hashGoogleSub(salted, "1234567890")).not.toBe(derived);
  });
});

describe("recordGoogleConsent", () => {
  it("writes the grant and CONSENT_GRANTED once, however many sign-ins", async () => {
    await recordGoogleConsent(db, key, userId, "sub-1");
    await recordGoogleConsent(db, key, userId, "sub-1");
    expect(await db.googleGrant.findMany({ select: { subHash: true } })).toEqual([
      { subHash: hashGoogleSub(key, "sub-1") },
    ]);
    expect(await events()).toEqual([{ name: "CONSENT_GRANTED", userId, sessionId: null }]);
  });

  it("keeps the cap's count after the account is deleted", async () => {
    await recordGoogleConsent(db, key, userId, "sub-1");
    await db.user.delete({ where: { id: userId } });
    const again = (await db.user.create({ data: { email: "marina@exemplo.com.br" } })).id;
    await recordGoogleConsent(db, key, again, "sub-1");
    expect(await db.googleGrant.count()).toBe(1);
    // A new account is a new signup for the funnel.
    expect((await events()).map((e) => e.userId)).toEqual([null, again]);
  });
});

describe("linkFunnelSession (D133)", () => {
  it("puts the tab's id on a fresh CONSENT_GRANTED only, once", async () => {
    const now = new Date("2026-12-14T15:00:00Z");
    await recordOnce(db, userId, "CONSENT_GRANTED", new Date(now.getTime() - 5 * 60_000));
    await linkFunnelSession(db, userId, SESSION, now);
    await linkFunnelSession(db, userId, "aaaaaaaa-3c2d-4e1f-9a8b-7c6d5e4f3a2b", now);
    expect(await events()).toEqual([{ name: "CONSENT_GRANTED", userId, sessionId: SESSION }]);
  });

  it("leaves an old signup alone", async () => {
    const now = new Date("2026-12-14T15:00:00Z");
    await recordOnce(db, userId, "CONSENT_GRANTED", new Date("2026-11-01T12:00:00Z"));
    await linkFunnelSession(db, userId, SESSION, now);
    expect((await events())[0].sessionId).toBeNull();
  });
});

describe("AI_CONNECTED and FIRST_BOARD_SEEN (D134)", () => {
  it("are written once per user", async () => {
    expect(await recordOnce(db, userId, "AI_CONNECTED")).toBe(true);
    expect(await recordOnce(db, userId, "AI_CONNECTED")).toBe(false);
    await recordFirstBoardSeen(db, userId);
    resetFirstBoardMemory();
    await recordFirstBoardSeen(db, userId);
    expect((await events()).map((e) => e.name).sort()).toEqual([
      "AI_CONNECTED",
      "FIRST_BOARD_SEEN",
    ]);
  });
});

describe("backfillFunnel", () => {
  it("dates the events of existing accounts when they happened, once", async () => {
    const created = new Date("2026-10-20T12:00:00Z");
    const synced = new Date("2026-10-20T12:09:00Z");
    await db.googleAccount.create({
      data: {
        userId,
        googleSub: "sub-1",
        email: "marina@exemplo.com.br",
        scope: "",
        createdAt: created,
        firstSyncCompletedAt: synced,
      },
    });
    await db.llmConnection.create({
      data: { userId, provider: "ANTHROPIC", status: "CONNECTED", createdAt: synced },
    });
    expect(await backfillFunnel(db, key)).toEqual({ grants: 1, events: 3 });
    expect(await backfillFunnel(db, key)).toEqual({ grants: 0, events: 0 });
    const rows = await db.funnelEvent.findMany({
      orderBy: { name: "asc" },
      select: { name: true, at: true },
    });
    expect(rows).toEqual([
      { name: "CONSENT_GRANTED", at: created },
      { name: "AI_CONNECTED", at: synced },
      { name: "FIRST_BOARD_SEEN", at: synced },
    ]);
    // A later real sign-in adds nothing.
    await recordGoogleConsent(db, key, userId, "sub-1");
    expect(await db.funnelEvent.count()).toBe(3);
  });
});
