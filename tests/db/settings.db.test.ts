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

  it("saves the reading window, 7 days by default (task 1.5 of tasks-0002, D28)", async () => {
    expect((await getSettingsView(userId, db)).readWindowDays).toBe(7);
    await updateSettings(db, userId, { readWindowDays: 30 });
    expect((await getSettingsView(userId, db)).readWindowDays).toBe(30);
    // The database refuses any other value, even past the app's own check.
    await expect(
      db.settings.update({ where: { userId }, data: { readWindowDays: 14 } }),
    ).rejects.toThrow(/settings_read_window_days_check/);
  });
});
