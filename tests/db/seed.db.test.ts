import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { SEED_USER_EMAIL } from "../../prisma/seed-data";
import { assertLocalDatabase, seed } from "../../prisma/seed";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
const now = new Date("2026-12-09T18:30:00Z");

beforeEach(() => resetTestDb(db));
afterAll(() => db.$disconnect());

describe("seed", () => {
  it("writes the design's board for the seed user", async () => {
    const summary = await seed(db, now);
    const openOnBoard = await db.note.count({
      where: { userId: summary.userId, status: "OPEN", category: { not: "SKIPPED" } },
    });

    expect(openOnBoard).toBe(summary.notesOnBoard);
    expect(summary.notesOnBoard).toBe(9);
    expect(await db.note.count({ where: { category: "SKIPPED" } })).toBe(summary.skipped);
    expect(await db.contact.count()).toBe(summary.contacts);
    expect(await db.customBoardPin.count()).toBe(1);
    expect(await db.dailySummary.count()).toBe(1);
    expect(await db.settings.count()).toBe(1);
  });

  it("writes the v2 data: character counts, feedback, events and LLM calls", async () => {
    const summary = await seed(db, now);
    // cardChars always matches the card text, like the backfill computes it.
    const mismatched = await db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM notes
      WHERE card_chars <> char_length(title) + char_length(summary) + coalesce(char_length(task), 0)`;
    expect(Number(mismatched[0].n)).toBe(0);
    expect(await db.note.count({ where: { threadChars: { gt: 0 } } })).toBeGreaterThan(30);

    const rejected = await db.note.count({ where: { status: "REJECTED" } });
    expect(await db.feedbackEvent.count({ where: { kind: "REJECTED" } })).toBe(rejected);
    expect(await db.feedbackEvent.count({ where: { kind: "NOT_IMPORTANT" } })).toBe(1);

    // Every due date has its deadline event (PRD 0002 req. 42).
    const withDue = await db.note.count({ where: { dueDate: { not: null } } });
    expect(await db.calendarEvent.count({ where: { status: "DEADLINE" } })).toBe(withDue);
    expect(await db.calendarEvent.count()).toBe(summary.calendarEvents);
    expect(summary.calendarEvents).toBeGreaterThan(withDue);

    expect(await db.llmCall.count()).toBe(summary.llmCalls);
    expect(await db.llmCall.count({ where: { ok: false } })).toBe(2);
  });

  it("can run twice without duplicating anything", async () => {
    await seed(db, now);
    const counts = async () =>
      Promise.all([db.user.count(), db.thread.count(), db.note.count(), db.contact.count()]);
    const first = await counts();

    await seed(db, now);
    expect(await counts()).toEqual(first);
  });

  it("leaves other users' data alone", async () => {
    await db.user.create({ data: { email: "someone-else@example.com" } });
    await seed(db, now);
    expect(await db.user.count()).toBe(2);
    expect(await db.user.findUnique({ where: { email: SEED_USER_EMAIL } })).not.toBeNull();
  });

  it("excludes no-reply senders from contacts (PRD req. 36)", async () => {
    await seed(db, now);
    const emails = (await db.contact.findMany({ select: { email: true } })).map((c) => c.email);
    expect(emails).not.toContain(SEED_USER_EMAIL);
    expect(emails.filter((e) => /no-?reply|notifications/.test(e))).toEqual([]);
  });

  it("stores no secrets: no tokens or API keys", async () => {
    await seed(db, now);
    const account = await db.googleAccount.findFirstOrThrow();
    const llm = await db.llmConnection.findFirstOrThrow();
    expect([account.refreshTokenEnc, account.accessTokenEnc, llm.apiKeyEnc]).toEqual([
      null,
      null,
      null,
    ]);
  });
});

describe("assertLocalDatabase", () => {
  it("accepts local databases only", () => {
    expect(assertLocalDatabase("postgresql://p:p@localhost:5432/pinbox")).toContain("localhost");
    expect(assertLocalDatabase("postgresql://p:p@127.0.0.1:5432/pinbox")).toContain("127.0.0.1");
    expect(() => assertLocalDatabase("postgresql://p:p@db.prod.example:5432/pinbox")).toThrow(
      "non-local",
    );
    expect(() => assertLocalDatabase(undefined)).toThrow("DATABASE_URL is missing");
  });
});
