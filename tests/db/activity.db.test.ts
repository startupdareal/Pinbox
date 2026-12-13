import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { LAST_SEEN_EVERY_MS, recordActivity, resetActivityMemory } from "@/server/activity/record";
import { createTestDb, resetTestDb } from "./test-db";

// Task 2.2 of tasks-0006: activity days and "Último acesso" (PRD 0006 req. 5, 27; D135).

const db = createTestDb();
let userId: string;

beforeEach(async () => {
  await resetTestDb(db);
  resetActivityMemory();
  userId = (await db.user.create({ data: { email: "marina@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

const days = async () =>
  (await db.userActivityDay.findMany({ where: { userId }, orderBy: { day: "asc" } })).map((r) =>
    r.day.toISOString().slice(0, 10),
  );
const lastSeen = async () =>
  (await db.user.findUniqueOrThrow({ where: { id: userId } })).lastSeenAt?.toISOString();

describe("recordActivity", () => {
  it("writes one row per São Paulo day, however many requests", async () => {
    const at = new Date("2026-12-14T02:30:00Z"); // 23:30 on the 13th in São Paulo
    for (let i = 0; i < 5; i++) await recordActivity(db, userId, at);
    expect(await days()).toEqual(["2026-12-13"]);
    await recordActivity(db, userId, new Date("2026-12-14T03:30:00Z")); // 00:30 on the 14th
    expect(await days()).toEqual(["2026-12-13", "2026-12-14"]);
  });

  it("doesn't fail when another process already wrote the day", async () => {
    const at = new Date("2026-12-14T15:00:00Z");
    await recordActivity(db, userId, at);
    resetActivityMemory();
    await expect(recordActivity(db, userId, at)).resolves.toBeUndefined();
    expect(await days()).toEqual(["2026-12-14"]);
  });

  it("updates lastSeenAt at most every 10 minutes", async () => {
    const start = new Date("2026-12-14T15:00:00Z");
    await recordActivity(db, userId, start);
    expect(await lastSeen()).toBe(start.toISOString());
    await recordActivity(db, userId, new Date(start.getTime() + LAST_SEEN_EVERY_MS - 1));
    expect(await lastSeen()).toBe(start.toISOString());
    const later = new Date(start.getTime() + LAST_SEEN_EVERY_MS);
    await recordActivity(db, userId, later);
    expect(await lastSeen()).toBe(later.toISOString());
  });
});
