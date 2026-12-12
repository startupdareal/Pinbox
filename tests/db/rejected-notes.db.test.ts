import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { NoteCategory, NoteStatus } from "@/generated/prisma/client";
import { loadMatchThreads } from "@/server/boards/match";
import { loadBoardNotes, countSkipped } from "@/server/queries/board";
import { loadContacts } from "@/server/queries/contacts";
import { loadSkipped } from "@/server/queries/skipped";
import { createTestDb, resetTestDb } from "./test-db";

// Task 1.2 of tasks-0002: a REJECTED note (PRD 0002 req. 16) shows only in Stats. Every
// list that shows notes today must leave it out, whatever its category.

const db = createTestDb();
const now = new Date("2026-12-11T15:00:00Z");
let userId: string;
let contactId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
  contactId = (
    await db.contact.create({
      data: { userId, email: "dana@northwind.com", name: "Dana", lastEmailAt: now },
    })
  ).id;
});
afterAll(() => db.$disconnect());

async function note(category: NoteCategory, status: NoteStatus) {
  seq += 1;
  const thread = await db.thread.create({
    data: {
      userId,
      gmailThreadId: `g${seq}`,
      subject: "Assunto",
      messageCount: 1,
      firstMessageAt: now,
      lastMessageAt: now,
    },
  });
  await db.threadContact.create({ data: { threadId: thread.id, contactId, lastSeenAt: now } });
  await db.note.create({
    data: {
      userId,
      threadId: thread.id,
      llmCategory: category,
      category,
      skipReason: category === "SKIPPED" ? "NEWSLETTER" : null,
      status,
      title: `${category} ${status}`,
      summary: "…",
      sortAt: now,
      threadChars: 4200,
      cardChars: 180,
    },
  });
  return thread.id;
}

describe("REJECTED notes stay out of every list (task 1.2)", () => {
  it("stores the character counts, defaulting to 0", async () => {
    await note("NEEDS_REPLY", "REJECTED");
    const thread = await db.thread.create({
      data: {
        userId,
        gmailThreadId: "old",
        subject: "S",
        messageCount: 1,
        firstMessageAt: now,
        lastMessageAt: now,
      },
    });
    await db.note.create({
      data: {
        userId,
        threadId: thread.id,
        llmCategory: "GOOD_TO_KNOW",
        category: "GOOD_TO_KNOW",
        title: "Antiga",
        summary: "…",
        sortAt: now,
      },
    });
    const rows = await db.note.findMany({
      orderBy: { title: "asc" },
      select: { title: true, status: true, threadChars: true, cardChars: true },
    });
    expect(rows).toEqual([
      { title: "Antiga", status: "OPEN", threadChars: 0, cardChars: 0 },
      { title: "NEEDS_REPLY REJECTED", status: "REJECTED", threadChars: 4200, cardChars: 180 },
    ]);
  });

  it("the board, Ignorados, contacts and custom-board matching leave them out", async () => {
    const open = await note("NEEDS_ACTION", "OPEN");
    await note("NEEDS_REPLY", "REJECTED");
    await note("SKIPPED", "REJECTED");

    expect((await loadBoardNotes(db, userId)).map((n) => n.threadId)).toEqual([open]);
    expect(await loadSkipped(db, userId)).toEqual([]);
    expect(Object.values(await countSkipped(db, userId))).toEqual([0, 0, 0, 0, 0]);

    // Only the open Needs action note counts for the contact, not the rejected Needs reply.
    const [contact] = await loadContacts(
      db,
      userId,
      now,
      "America/Sao_Paulo",
      new Date("2026-11-11T15:00:00Z"),
    );
    expect(contact.status.kind).toBe("NEEDS_ACTION");
    expect(contact.openTopic?.threadId).toBe(open);

    expect((await loadMatchThreads(db, userId, now)).map((t) => t.threadId)).toEqual([open]);
  });
});
