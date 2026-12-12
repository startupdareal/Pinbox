import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { backfillTimeEntries } from "@/server/notes/backfill-time-entries";
import { createTestDb, resetTestDb } from "./test-db";

// PRD 0004 req. 14, D86: one entry per note that has none.

const db = createTestDb();
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  seq = 0;
  userId = (
    await db.user.create({ data: { email: "voce@exemplo.com.br", settings: { create: {} } } })
  ).id;
});
afterAll(() => db.$disconnect());

/** A thread with messages at the given times, and its note. */
async function note(opts: { threadChars: number; cardChars?: number; sent: string[] }) {
  seq += 1;
  const times = opts.sent.map((iso) => new Date(iso));
  const last = new Date(Math.max(...times.map((t) => t.getTime())));
  const thread = await db.thread.create({
    data: {
      userId,
      gmailThreadId: `t${seq}`,
      subject: "Reunião",
      messageCount: times.length,
      firstMessageAt: times[0],
      lastMessageAt: last,
      analysisState: opts.threadChars > 0 ? "DONE" : "FAILED",
    },
  });
  for (const [i, sentAt] of times.entries()) {
    await db.messageMeta.create({
      data: {
        userId,
        threadId: thread.id,
        gmailMessageId: `t${seq}-m${i}`,
        sentAt,
        fromEmail: "ana@empresa.com.br",
        isFromUser: false,
      },
    });
  }
  return db.note.create({
    data: {
      userId,
      threadId: thread.id,
      llmCategory: "NEEDS_REPLY",
      category: "NEEDS_REPLY",
      title: "Ana pede confirmação",
      summary: "Ana quer saber se você confirma.",
      sortAt: last,
      threadChars: opts.threadChars,
      cardChars: opts.cardChars ?? 60,
    },
  });
}

describe("backfillTimeEntries (D86)", () => {
  it("writes one entry per note, dated by the thread's last message in the user's zone", async () => {
    // 01:30 UTC on the 11th is the 10th in São Paulo.
    const measured = await note({
      threadChars: 4200,
      cardChars: 180,
      sent: ["2026-12-09T13:00:00Z", "2026-12-11T01:30:00Z"],
    });

    expect(await backfillTimeEntries(db)).toEqual({ written: 1, noTimeData: 0, markersSet: 1 });

    const [entry] = await db.timeSavedEntry.findMany();
    expect(entry).toMatchObject({
      userId,
      noteId: measured.id,
      day: new Date("2026-12-10T00:00:00Z"),
      newChars: 4200,
      cardChars: 180,
      noTimeData: false,
    });
    const after = await db.note.findUniqueOrThrow({ where: { id: measured.id } });
    expect(after.coveredUntil).toEqual(new Date("2026-12-11T01:30:00Z"));
  });

  it("flags notes without a conversation length, and gives them no marker (D74)", async () => {
    const unmeasured = await note({ threadChars: 0, sent: ["2026-12-09T13:00:00Z"] });

    expect(await backfillTimeEntries(db)).toEqual({ written: 1, noTimeData: 1, markersSet: 0 });

    expect(await db.timeSavedEntry.findFirstOrThrow()).toMatchObject({
      newChars: 0,
      noTimeData: true,
    });
    const after = await db.note.findUniqueOrThrow({ where: { id: unmeasured.id } });
    expect(after.coveredUntil).toBeNull();
  });

  it("skips notes that already have entries, so a second run writes nothing", async () => {
    await note({ threadChars: 900, sent: ["2026-12-09T13:00:00Z"] });
    const analysed = await note({ threadChars: 1200, sent: ["2026-12-10T13:00:00Z"] });
    // Written by process-thread after v4 shipped.
    await db.timeSavedEntry.create({
      data: {
        userId,
        noteId: analysed.id,
        day: new Date("2026-12-10T00:00:00Z"),
        newChars: 1200,
        cardChars: 60,
      },
    });

    expect((await backfillTimeEntries(db)).written).toBe(1);
    expect(await backfillTimeEntries(db)).toEqual({ written: 0, noTimeData: 0, markersSet: 0 });
    expect(await db.timeSavedEntry.count({ where: { noteId: analysed.id } })).toBe(1);
    expect(await db.timeSavedEntry.count()).toBe(2);
  });

  it("uses each user's own time zone", async () => {
    await db.settings.update({ where: { userId }, data: { timeZone: "Asia/Tokyo" } });
    await note({ threadChars: 500, sent: ["2026-12-09T23:00:00Z"] });
    await backfillTimeEntries(db);
    expect((await db.timeSavedEntry.findFirstOrThrow()).day).toEqual(
      new Date("2026-12-10T00:00:00Z"),
    );
  });
});
