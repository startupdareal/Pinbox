import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, getSettingsView } from "@/server/queries/settings";
import { updateSettings } from "@/server/settings/update";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
let userId: string;
let otherId: string;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (
    await db.user.create({ data: { email: "voce@exemplo.com.br", settings: { create: {} } } })
  ).id;
  otherId = (
    await db.user.create({ data: { email: "outra@exemplo.com.br", settings: { create: {} } } })
  ).id;
});
afterAll(() => db.$disconnect());

describe("updateSettings (task 10.1)", () => {
  it("saves only the fields sent, for this user only", async () => {
    await expect(
      updateSettings(db, userId, { tiltNotes: false, dailySummaryTime: "18:00" }),
    ).resolves.toEqual({
      ok: true,
      patch: { tiltNotes: false, dailySummaryTime: "18:00" },
      movedNotes: 0,
      widenedWindow: false,
      awaitingSwitchedOn: false,
    });
    expect(await getSettingsView(userId, db)).toEqual({
      ...DEFAULT_SETTINGS,
      tiltNotes: false,
      dailySummaryTime: "18:00",
    });
    expect(await getSettingsView(otherId, db)).toEqual(DEFAULT_SETTINGS);
  });

  it("writes nothing for an invalid change", async () => {
    await expect(updateSettings(db, userId, { userId: otherId })).resolves.toEqual({
      ok: false,
      reason: "invalid",
    });
    await expect(updateSettings(db, userId, { timeZone: "Nowhere/City" })).resolves.toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(await getSettingsView(userId, db)).toEqual(DEFAULT_SETTINGS);
  });

  it("creates the row for an account without one", async () => {
    const bare = (await db.user.create({ data: { email: "sem@exemplo.com.br" } })).id;
    expect(await getSettingsView(bare, db)).toEqual(DEFAULT_SETTINGS);
    await updateSettings(db, bare, { aiLanguage: "EN" });
    expect((await getSettingsView(bare, db)).aiLanguage).toBe("EN");
  });

  it("reports a wider reading window, so its threads get queued (task 3.2)", async () => {
    const widened = async (days: 30 | 15 | 7 | 3 | 1) => {
      const result = await updateSettings(db, userId, { readWindowDays: days });
      return result.ok && result.widenedWindow;
    };
    await expect(widened(30)).resolves.toBe(true); // 7 → 30
    await expect(widened(30)).resolves.toBe(false); // unchanged
    await expect(widened(3)).resolves.toBe(false); // narrower: nothing to queue (D39)
    await expect(widened(15)).resolves.toBe(true);
    const other = await updateSettings(db, userId, { tiltNotes: false });
    expect(other.ok && other.widenedWindow).toBe(false);
  });

  it("saves the reading window, 7 days by default (task 1.5 of tasks-0002, D28)", async () => {
    expect((await getSettingsView(userId, db)).readWindowDays).toBe(7);
    await updateSettings(db, userId, { readWindowDays: 30 });
    expect((await getSettingsView(userId, db)).readWindowDays).toBe(30);
    // The database refuses any other value, even past the app's own check.
    await expect(
      db.settings.update({ where: { userId }, data: { readWindowDays: 14 } }),
    ).rejects.toThrow(/settings_read_window_days_check/);
  });

  it("saves the Aguardando switch and wait; neither moves any note (PRD 0005 req. 3, 34)", async () => {
    const thread = await db.thread.create({
      data: {
        userId,
        gmailThreadId: "g1",
        subject: "Proposta",
        messageCount: 1,
        firstMessageAt: new Date(),
        lastMessageAt: new Date(),
      },
    });
    await db.note.create({
      data: {
        userId,
        threadId: thread.id,
        llmCategory: "AWAITING_REPLY",
        category: "AWAITING_REPLY",
        title: "Proposta enviada",
        summary: "…",
        sortAt: new Date(),
      },
    });

    const off = await updateSettings(db, userId, { showAwaitingReply: false });
    expect(off.ok && off.movedNotes).toBe(0);
    await updateSettings(db, userId, { followUpAfterBusinessDays: 5 });
    expect(await getSettingsView(userId, db)).toMatchObject({
      showAwaitingReply: false,
      followUpAfterBusinessDays: 5,
    });
    // Off never sends these post-its to Ignorados (a D13 exception).
    expect(await db.note.findFirstOrThrow({ where: { userId } })).toMatchObject({
      category: "AWAITING_REPLY",
      skipReason: null,
    });
    // Turning another switch off reapplies D13 to every note, and still leaves it alone.
    await updateSettings(db, userId, { showNeedsReply: false });
    expect((await db.note.findFirstOrThrow({ where: { userId } })).category).toBe("AWAITING_REPLY");
    await expect(updateSettings(db, userId, { followUpAfterBusinessDays: 4 })).resolves.toEqual({
      ok: false,
      reason: "invalid",
    });
  });
});
