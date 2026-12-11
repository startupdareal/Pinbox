import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, resetTestDb } from "./test-db";

// Task 1.4 of tasks-0002: CalendarEvent (PRD 0002 req. 43) and LlmCall (req. 55).

const db = createTestDb();
const now = new Date("2026-12-11T15:00:00Z");
let userId: string;
let threadId: string;
let noteId: string;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
  threadId = (
    await db.thread.create({
      data: {
        userId,
        gmailThreadId: "g1",
        subject: "Entrevista",
        messageCount: 1,
        firstMessageAt: now,
        lastMessageAt: now,
      },
    })
  ).id;
  noteId = (
    await db.note.create({
      data: {
        userId,
        threadId,
        llmCategory: "NEEDS_REPLY",
        category: "NEEDS_REPLY",
        title: "Entrevista",
        summary: "…",
        sortAt: now,
      },
    })
  ).id;
});
afterAll(() => db.$disconnect());

const start = new Date("2026-12-17T13:00:00Z");
const event = (title = "Entrevista: system design", at = start) =>
  db.calendarEvent.create({
    data: {
      userId,
      threadId,
      noteId,
      title,
      start: at,
      end: new Date(at.getTime() + 90 * 60_000),
      status: "PROPOSED",
      reason: "A Priya propôs o horário.",
      participants: ["Priya"],
    },
  });

describe("CalendarEvent (task 1.4)", () => {
  it("stores an event with its defaults", async () => {
    const created = await event();
    expect(created).toMatchObject({ allDay: false, hidden: false, location: null });
  });

  it("is unique by thread, start and title", async () => {
    await event();
    await expect(event()).rejects.toThrow(/Unique constraint/);
    await expect(event("Outra reunião")).resolves.toBeTruthy();
  });

  it("refuses an end before the start", async () => {
    await expect(
      db.calendarEvent.create({
        data: {
          userId,
          threadId,
          noteId,
          title: "X",
          start,
          end: new Date(start.getTime() - 1),
          status: "CONFIRMED",
          reason: "…",
        },
      }),
    ).rejects.toThrow(/calendar_events_end_check/);
  });

  it("goes with its thread; a NOT_AN_EVENT feedback event keeps its row", async () => {
    const created = await event();
    const feedback = await db.feedbackEvent.create({
      data: { userId, kind: "NOT_AN_EVENT", category: "NEEDS_REPLY", calendarEventId: created.id },
    });
    await db.thread.delete({ where: { id: threadId } });
    expect(await db.calendarEvent.count()).toBe(0);
    expect(
      await db.feedbackEvent.findUniqueOrThrow({
        where: { id: feedback.id },
        select: { calendarEventId: true, threadId: true },
      }),
    ).toEqual({ calendarEventId: null, threadId: null });
  });
});

describe("LlmCall (task 1.4)", () => {
  const call = (threadRef: string | null, tokensIn = 1200) =>
    db.llmCall.create({
      data: {
        userId,
        threadId: threadRef,
        purpose: "CLASSIFY",
        provider: "OLLAMA",
        model: "llama3.1",
        tokensIn,
        tokensOut: 300,
        latencyMs: 5400,
        ok: true,
      },
    });

  it("keeps the row when its thread is deleted, for the totals in Stats", async () => {
    const created = await call(threadId);
    await db.thread.delete({ where: { id: threadId } });
    expect(
      await db.llmCall.findUniqueOrThrow({ where: { id: created.id }, select: { threadId: true } }),
    ).toEqual({ threadId: null });
  });

  it("refuses negative counts", async () => {
    await expect(call(null, -1)).rejects.toThrow(/llm_calls_counts_check/);
  });

  it("goes with its user", async () => {
    await call(null);
    await db.user.delete({ where: { id: userId } });
    expect(await db.llmCall.count()).toBe(0);
  });
});
