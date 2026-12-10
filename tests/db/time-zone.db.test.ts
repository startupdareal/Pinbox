import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adoptBrowserTimeZone } from "@/server/settings/time-zone";
import { updateSettings } from "@/server/settings/update";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const NOW = new Date("2026-12-10T12:00:00Z");
let userId: string;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (
    await db.user.create({ data: { email: "voce@exemplo.com.br", settings: { create: {} } } })
  ).id;
});
afterAll(() => db.$disconnect());

const zone = () =>
  db.settings.findUniqueOrThrow({
    where: { userId },
    select: { timeZone: true, timeZoneSetAt: true },
  });

describe("the browser's time zone (task 10.5)", () => {
  it("replaces the default on the first visit, once", async () => {
    expect(await zone()).toEqual({ timeZone: "America/Sao_Paulo", timeZoneSetAt: null });
    await expect(adoptBrowserTimeZone(db, userId, "America/Manaus", NOW)).resolves.toBe("adopted");
    expect(await zone()).toEqual({ timeZone: "America/Manaus", timeZoneSetAt: NOW });

    await expect(adoptBrowserTimeZone(db, userId, "Europe/Lisbon", NOW)).resolves.toBe(
      "already_set",
    );
    expect((await zone()).timeZone).toBe("America/Manaus");
  });

  it("never overrides a zone picked in Settings", async () => {
    await updateSettings(db, userId, { timeZone: "America/Noronha" });
    expect((await zone()).timeZoneSetAt).not.toBeNull();
    await expect(adoptBrowserTimeZone(db, userId, "Europe/Lisbon", NOW)).resolves.toBe(
      "already_set",
    );
    expect((await zone()).timeZone).toBe("America/Noronha");
  });

  it("ignores anything that isn't a real zone", async () => {
    for (const bad of ["Mars/Olympus", "", 42, null]) {
      await expect(adoptBrowserTimeZone(db, userId, bad, NOW)).resolves.toBe("invalid");
    }
    expect(await zone()).toEqual({ timeZone: "America/Sao_Paulo", timeZoneSetAt: null });
  });

  it("other Settings changes don't count as picking a zone", async () => {
    await updateSettings(db, userId, { aiLanguage: "EN" });
    expect((await zone()).timeZoneSetAt).toBeNull();
  });
});
