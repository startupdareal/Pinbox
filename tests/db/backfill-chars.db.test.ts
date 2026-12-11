import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { cardChars } from "@/server/notes/chars";
import { backfillNoteChars } from "@/server/notes/backfill-chars";
import { createTestDb, resetTestDb } from "./test-db";

// Task 1.7 of tasks-0002 (D35): cardChars for every note, threadChars left alone.

const db = createTestDb();
const at = new Date("2026-12-09T12:00:00Z");
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

async function note(card: { title: string; summary: string; task?: string }, threadChars = 0) {
  seq += 1;
  const thread = await db.thread.create({
    data: {
      userId,
      gmailThreadId: `g${seq}`,
      subject: "S",
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
    },
  });
  return (
    await db.note.create({
      data: {
        userId,
        threadId: thread.id,
        llmCategory: "NEEDS_ACTION",
        category: "NEEDS_ACTION",
        ...card,
        sortAt: at,
        threadChars,
      },
    })
  ).id;
}

describe("backfillNoteChars (task 1.7)", () => {
  it("fills cardChars like the app counts them, keeps threadChars, and is idempotent", async () => {
    const legacy = {
      title: "Reunião 😀",
      summary: "Confirmar a pauta até amanhã.",
      task: "Responder",
    };
    const fresh = { title: "Aviso", summary: "Nada a fazer." };
    const a = await note(legacy);
    const b = await note(fresh, 5200);

    await expect(backfillNoteChars(db)).resolves.toEqual({
      cardCharsUpdated: 2,
      threadCharsUnknown: 1,
    });
    const rows = await db.note.findMany({
      where: { id: { in: [a, b] } },
      select: { id: true, cardChars: true, threadChars: true },
    });
    expect(rows.find((r) => r.id === a)).toMatchObject({
      cardChars: cardChars(legacy),
      threadChars: 0,
    });
    expect(rows.find((r) => r.id === b)).toMatchObject({
      cardChars: cardChars(fresh),
      threadChars: 5200,
    });

    await expect(backfillNoteChars(db)).resolves.toEqual({
      cardCharsUpdated: 0,
      threadCharsUnknown: 1,
    });
  });
});
