import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();

beforeEach(() => resetTestDb(db));
afterAll(() => db.$disconnect());

async function createUser(email = "ana@example.com") {
  return db.user.create({ data: { email, settings: { create: {} } }, include: { settings: true } });
}

async function createThread(userId: string, gmailThreadId = "t1") {
  const now = new Date();
  return db.thread.create({
    data: {
      userId,
      gmailThreadId,
      subject: "Renovação do 1º tri",
      messageCount: 1,
      firstMessageAt: now,
      lastMessageAt: now,
    },
  });
}

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

describe("database schema", () => {
  it("creates settings with the PRD defaults", async () => {
    const { settings } = await createUser();
    expect(settings).toMatchObject({
      showNeedsReply: true,
      showNeedsAction: true,
      showDeadlines: true,
      showGoodToKnow: true,
      showNewsletters: false,
      syncFrequency: "HOURLY",
      dailySummaryTime: "08:00",
      aiLanguage: "PT_BR",
      tiltNotes: true,
      showAwaitingReply: true,
      followUpAfterBusinessDays: 3,
    });
  });

  it("allows one thread per Gmail thread ID per user", async () => {
    const ana = await createUser();
    const bia = await createUser("bia@example.com");
    await createThread(ana.id, "t1");
    await createThread(bia.id, "t1"); // same Gmail ID, other user: fine

    await expect(createThread(ana.id, "t1")).rejects.toSatisfy(isUniqueViolation);
  });

  it("allows one note per thread", async () => {
    const user = await createUser();
    const thread = await createThread(user.id);
    const note = {
      userId: user.id,
      threadId: thread.id,
      llmCategory: "NEEDS_REPLY" as const,
      category: "NEEDS_REPLY" as const,
      title: "A Northwind quer um sim",
      summary: "Confirme o upgrade.",
      sortAt: thread.lastMessageAt,
    };
    await db.note.create({ data: note });

    await expect(db.note.create({ data: note })).rejects.toSatisfy(isUniqueViolation);
  });

  it("stores a 64-bit Gmail historyId without losing precision", async () => {
    const user = await createUser();
    const big = 9_007_199_254_740_993n; // above Number.MAX_SAFE_INTEGER
    await db.thread.update({
      where: { id: (await createThread(user.id)).id },
      data: { historyId: big },
    });
    const thread = await db.thread.findFirstOrThrow({ where: { userId: user.id } });
    expect(thread.historyId).toBe(big);
  });

  it("deletes everything a user owns when the user is deleted", async () => {
    const user = await createUser();
    const thread = await createThread(user.id);
    const contact = await db.contact.create({
      data: { userId: user.id, email: "dana@northwind.com", lastEmailAt: new Date() },
    });
    const board = await db.customBoard.create({
      data: { userId: user.id, name: "Mudança", goal: "Tudo sobre a mudança de janeiro" },
    });
    await db.$transaction([
      db.messageMeta.create({
        data: {
          userId: user.id,
          threadId: thread.id,
          gmailMessageId: "m1",
          sentAt: new Date(),
          fromEmail: "dana@northwind.com",
          isFromUser: false,
        },
      }),
      db.threadContact.create({
        data: { threadId: thread.id, contactId: contact.id, lastSeenAt: new Date() },
      }),
      db.customBoardPin.create({
        data: { boardId: board.id, threadId: thread.id, score: 0.8, promptVersion: "v1" },
      }),
      db.feedbackEvent.create({
        data: { userId: user.id, threadId: thread.id, kind: "DONE", category: "NEEDS_REPLY" },
      }),
      db.googleAccount.create({
        data: { userId: user.id, googleSub: "g-1", email: user.email, scope: "openid" },
      }),
      db.llmConnection.create({ data: { userId: user.id, provider: "OLLAMA" } }),
    ]);
    const note = await db.note.create({
      data: {
        userId: user.id,
        threadId: thread.id,
        llmCategory: "NEEDS_REPLY",
        category: "NEEDS_REPLY",
        title: "A Northwind quer um sim",
        summary: "Confirme o upgrade.",
        sortAt: thread.lastMessageAt,
      },
    });
    await db.timeSavedEntry.create({
      data: { userId: user.id, noteId: note.id, day: new Date(), newChars: 900, cardChars: 120 },
    });

    await db.user.delete({ where: { id: user.id } });

    const counts = await Promise.all([
      db.settings.count(),
      db.thread.count(),
      db.messageMeta.count(),
      db.contact.count(),
      db.threadContact.count(),
      db.customBoard.count(),
      db.customBoardPin.count(),
      db.feedbackEvent.count(),
      db.googleAccount.count(),
      db.llmConnection.count(),
      db.note.count(),
      db.timeSavedEntry.count(),
    ]);
    expect(counts).toEqual(counts.map(() => 0));
  });

  it("deletes a note's time-saved entries with the note, and only them (PRD 0004, D71)", async () => {
    const user = await createUser();
    const notes = [];
    for (const gmailThreadId of ["t1", "t2"]) {
      const thread = await createThread(user.id, gmailThreadId);
      notes.push(
        await db.note.create({
          data: {
            userId: user.id,
            threadId: thread.id,
            llmCategory: "NEEDS_REPLY",
            category: "NEEDS_REPLY",
            title: "A Northwind quer um sim",
            summary: "Confirme o upgrade.",
            sortAt: thread.lastMessageAt,
          },
        }),
      );
    }
    for (const note of notes) {
      await db.timeSavedEntry.create({
        data: {
          userId: user.id,
          noteId: note.id,
          day: new Date("2026-12-11T00:00:00Z"),
          newChars: 4200,
          cardChars: 180,
        },
      });
    }

    await db.note.delete({ where: { id: notes[0].id } });
    const left = await db.timeSavedEntry.findMany();
    expect(left.map((e) => e.noteId)).toEqual([notes[1].id]);
    expect(left[0]).toMatchObject({ newChars: 4200, cardChars: 180, noTimeData: false });

    // A deleted thread takes its note, and the note its entries (D20).
    await db.thread.delete({ where: { id: notes[1].threadId } });
    expect(await db.timeSavedEntry.count()).toBe(0);
  });

  it("keeps feedback events when their thread is deleted", async () => {
    const user = await createUser();
    const thread = await createThread(user.id);
    await db.feedbackEvent.create({
      data: {
        userId: user.id,
        threadId: thread.id,
        kind: "NOT_IMPORTANT",
        category: "GOOD_TO_KNOW",
      },
    });

    await db.thread.delete({ where: { id: thread.id } });

    const event = await db.feedbackEvent.findFirstOrThrow();
    expect(event.threadId).toBeNull();
  });
});
