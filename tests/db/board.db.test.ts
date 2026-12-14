import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { AnalysisState, NoteCategory, NoteStatus } from "@/generated/prisma/client";
import { loadBoard, loadBoardNotes } from "@/server/queries/board";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

type Msg = { from: string; name?: string | null; at: string; mine?: boolean };

async function boardNote(
  opts: {
    category?: NoteCategory;
    status?: NoteStatus;
    at?: string;
    state?: AnalysisState;
    messages?: Msg[];
    contacts?: { email: string; name?: string | null; company?: string | null }[];
    owner?: string;
    dueDate?: string;
  } = {},
) {
  const owner = opts.owner ?? userId;
  const at = new Date(opts.at ?? "2026-12-09T10:00:00Z");
  const messages = opts.messages ?? [
    { from: "ana@example.com", name: "Ana Ribeiro", at: at.toISOString() },
  ];
  const thread = await db.thread.create({
    data: {
      userId: owner,
      gmailThreadId: `t${++seq}`,
      subject: "Assunto",
      messageCount: messages.length,
      firstMessageAt: at,
      lastMessageAt: at,
      analysisState: opts.state ?? "DONE",
      messages: {
        create: messages.map((m, i) => ({
          userId: owner,
          gmailMessageId: `m${seq}-${i}`,
          sentAt: new Date(m.at),
          fromName: m.name ?? null,
          fromEmail: m.from,
          isFromUser: m.mine ?? false,
          labelIds: [],
          attachmentNames: [],
        })),
      },
    },
  });
  for (const c of opts.contacts ?? []) {
    const contact = await db.contact.upsert({
      where: { userId_email: { userId: owner, email: c.email } },
      create: {
        userId: owner,
        email: c.email,
        name: c.name ?? null,
        company: c.company ?? null,
        lastEmailAt: at,
      },
      update: {},
    });
    await db.threadContact.create({
      data: { threadId: thread.id, contactId: contact.id, lastSeenAt: at },
    });
  }
  const category = opts.category ?? "NEEDS_REPLY";
  return db.note.create({
    data: {
      userId: owner,
      threadId: thread.id,
      llmCategory: category,
      category,
      status: opts.status ?? "OPEN",
      title: `Nota ${seq}`,
      summary: `Resumo ${seq}`,
      dueDate: opts.dueDate ? new Date(`${opts.dueDate}T00:00:00Z`) : null,
      sortAt: at,
    },
  });
}

describe("loadBoardNotes (task 6.1)", () => {
  it("returns this user's open board notes, newest first", async () => {
    const older = await boardNote({ at: "2026-12-01T10:00:00Z" });
    const newer = await boardNote({ at: "2026-12-09T10:00:00Z", category: "DEADLINE" });
    await boardNote({ category: "SKIPPED" });
    await boardNote({ status: "DONE" });
    await boardNote({ status: "EXPIRED" });
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    await boardNote({ owner: other.id });

    const notes = await loadBoardNotes(db, userId);
    expect(notes.map((n) => n.id)).toEqual([newer.id, older.id]);
  });

  it("gives what a note shows", async () => {
    const created = await boardNote({
      category: "DEADLINE",
      dueDate: "2026-12-14",
      at: "2026-12-09T10:00:00Z",
      messages: [
        { from: "Bruno@Example.com", name: "Bruno Tavares", at: "2026-12-08T10:00:00Z" },
        { from: "voce@exemplo.com.br", name: "Você", at: "2026-12-08T12:00:00Z", mine: true },
        { from: "carla@example.org", name: "Carla Mendes", at: "2026-12-09T09:00:00Z" },
        { from: "voce@exemplo.com.br", name: "Você", at: "2026-12-09T10:00:00Z", mine: true },
      ],
      contacts: [
        { email: "bruno@example.com", name: "Bruno Tavares", company: "Example" },
        { email: "carla@example.org", name: "Carla Mendes", company: "Example Org" },
      ],
    });
    const [n] = await loadBoardNotes(db, userId);
    expect(n).toEqual({
      id: created.id,
      threadId: created.threadId,
      category: "DEADLINE",
      actionKind: null,
      title: created.title,
      summary: created.summary,
      task: null,
      dueDate: "2026-12-14",
      sortAt: "2026-12-09T10:00:00.000Z",
      messageCount: 4,
      // The newest message from someone else, with their company.
      sender: { name: "Carla Mendes", email: "carla@example.org", company: "Example Org" },
      people: expect.arrayContaining([
        "Bruno Tavares",
        "bruno@example.com",
        "Carla Mendes",
        "carla@example.org",
      ]),
      failed: false,
      resolved: false,
      time: { conversationChars: 0, savedChars: 0, cardChars: 0 },
      // Only Aguardando post-its carry a cycle (PRD 0005).
      awaiting: null,
    });
  });

  it("matches the sender's contact case-insensitively and copes without one", async () => {
    await boardNote({
      messages: [{ from: "Ana@Example.com", name: null, at: "2026-12-09T10:00:00Z" }],
      contacts: [{ email: "ana@example.com", name: "Ana Ribeiro", company: "Example" }],
    });
    await boardNote({
      at: "2026-12-08T10:00:00Z",
      messages: [{ from: "x@example.net", name: "X", at: "2026-12-08T10:00:00Z" }],
    });
    const [withContact, without] = await loadBoardNotes(db, userId);
    expect(withContact.sender).toEqual({
      name: "Ana Ribeiro",
      email: "ana@example.com",
      company: "Example",
    });
    expect(without.sender).toEqual({ name: "X", email: "x@example.net", company: null });
    expect(without.people).toEqual([]);
  });

  it("marks the fallback note of a failed analysis", async () => {
    await boardNote({ category: "GOOD_TO_KNOW", state: "FAILED" });
    expect((await loadBoardNotes(db, userId))[0].failed).toBe(true);
  });
});

describe("loadBoard (task 6.3)", () => {
  const NOW = new Date("2026-12-10T15:00:00Z");

  it("brings the notes, sync status, time zone and tilt setting", async () => {
    await db.settings.create({ data: { userId, timeZone: "Europe/Lisbon", tiltNotes: false } });
    const created = await boardNote();
    const data = await loadBoard(db, userId, NOW);
    expect(data.notes.map((n) => n.id)).toEqual([created.id]);
    expect(data).toMatchObject({ timeZone: "Europe/Lisbon", tilt: false, now: NOW.toISOString() });
    expect(data.sync).toMatchObject({ account: "NONE", timeZone: "Europe/Lisbon" });
  });

  it("shows only threads inside the reading window: saved, or ?dias= (PRD 0002 req. 7–8)", async () => {
    const recent = await boardNote({ at: "2026-12-09T10:00:00Z" }); // 1 day ago
    const lastWeek = await boardNote({ at: "2026-12-05T10:00:00Z" }); // 5 days
    const older = await boardNote({ at: "2026-11-25T10:00:00Z" }); // 15 days
    await boardNote({ category: "SKIPPED", at: "2026-12-09T09:00:00Z" });
    await boardNote({ category: "SKIPPED", at: "2026-11-20T09:00:00Z" });
    const ids = (data: Awaited<ReturnType<typeof loadBoard>>) => data.notes.map((n) => n.id);
    const skipped = (data: Awaited<ReturnType<typeof loadBoard>>) =>
      Object.values(data.skippedByReason).reduce((sum, n) => sum + n, 0);

    // Saved default: 7 days.
    const byDefault = await loadBoard(db, userId, NOW);
    expect(ids(byDefault)).toEqual([recent.id, lastWeek.id]);
    expect(skipped(byDefault)).toBe(1);
    expect(byDefault.readWindow).toEqual({ active: 7, saved: 7 });

    // ?dias=30 for this page only: the saved value stays 7.
    const wide = await loadBoard(db, userId, NOW, 30);
    expect(ids(wide)).toEqual([recent.id, lastWeek.id, older.id]);
    expect(skipped(wide)).toBe(2);
    expect(wide.readWindow).toEqual({ active: 30, saved: 7 });

    await db.settings.create({ data: { userId, readWindowDays: 3 } });
    const saved3 = await loadBoard(db, userId, NOW);
    expect(ids(saved3)).toEqual([recent.id]);
    expect(saved3.readWindow).toEqual({ active: 3, saved: 3 });
  });

  it("counts waiting threads in the saved window, whatever ?dias= shows", async () => {
    await db.settings.create({ data: { userId, readWindowDays: 3 } });
    await boardNote({ state: "PENDING", at: "2026-12-09T10:00:00Z" });
    await boardNote({ state: "PENDING", at: "2026-12-01T10:00:00Z" });
    expect((await loadBoard(db, userId, NOW, 30)).waiting).toBe(1);
  });

  it("defaults to São Paulo and tilted notes without settings", async () => {
    expect(await loadBoard(db, userId, NOW)).toMatchObject({
      notes: [],
      timeZone: "America/Sao_Paulo",
      tilt: true,
    });
  });

  it("brings the latest daily summary, the summary time and the open skipped count (D24)", async () => {
    await db.settings.create({ data: { userId, dailySummaryTime: "18:00" } });
    for (const [day, text] of [
      ["2026-12-08", "Anteontem."],
      ["2026-12-09", "Ontem."],
    ]) {
      await db.dailySummary.create({
        data: {
          userId,
          date: new Date(`${day}T00:00:00Z`),
          periodStart: new Date(`${day}T00:00:00Z`),
          periodEnd: new Date(`${day}T21:00:00Z`),
          text,
          onBoardCount: 99,
          skippedCount: 99,
        },
      });
    }
    await boardNote();
    await boardNote({ category: "SKIPPED" });
    await boardNote({ category: "SKIPPED" });
    await boardNote({ category: "SKIPPED", status: "DONE" });

    expect(await loadBoard(db, userId, NOW)).toMatchObject({
      summary: { text: "Ontem.", periodStart: "2026-12-09T00:00:00.000Z" },
      summaryTime: "18:00",
      skippedByReason: { NEWSLETTER: 0, NOTIFICATION: 0, RECEIPT: 0, PROMOTION: 0, OTHER: 2 },
    });
  });

  it("has no summary before the first one, and the default time", async () => {
    expect(await loadBoard(db, userId, NOW)).toMatchObject({
      summary: null,
      summaryTime: "08:00",
      skippedByReason: { NEWSLETTER: 0, NOTIFICATION: 0, RECEIPT: 0, PROMOTION: 0, OTHER: 0 },
    });
  });

  it("brings the AI connection's state and the threads waiting for it", async () => {
    await db.llmConnection.create({
      data: { userId, provider: "OLLAMA", model: "llama3.1", status: "ERROR", lastError: "AUTH" },
    });
    const old = new Date(NOW.getTime() - 8 * 24 * 60 * 60 * 1000);
    for (const [state, at] of [
      ["PENDING", NOW],
      ["PENDING", NOW],
      ["DONE", NOW],
      // Older than 7 days: not analysed, so not counted as waiting (D25).
      ["PENDING", old],
    ] as const) {
      await db.thread.create({
        data: {
          userId,
          gmailThreadId: `w${++seq}`,
          subject: "Assunto",
          messageCount: 1,
          firstMessageAt: at,
          lastMessageAt: at,
          analysisState: state,
        },
      });
    }
    expect(await loadBoard(db, userId, NOW)).toMatchObject({
      llm: { status: "ERROR", lastError: "AUTH" },
      waiting: 2,
    });
  });

  it("hides every note of a switched-off category, even ones moved onto the board (D13)", async () => {
    await db.settings.create({ data: { userId, showGoodToKnow: false } });
    const reply = await boardNote();
    const rescued = await boardNote({ category: "GOOD_TO_KNOW" });
    await db.note.update({ where: { id: rescued.id }, data: { override: "SHOULD_BE_ON_BOARD" } });
    await boardNote({ category: "GOOD_TO_KNOW", status: "DONE" });

    const board = await loadBoard(db, userId, NOW);
    expect(board.notes.map((n) => n.id)).toEqual([reply.id]);
    expect(board.hiddenCategories).toEqual(["GOOD_TO_KNOW"]);

    // Switched on again, the moved note is back, still marked.
    await db.settings.update({ where: { userId }, data: { showGoodToKnow: true } });
    const again = await loadBoard(db, userId, NOW);
    expect(again.notes.map((n) => n.id)).toContain(rescued.id);
    expect(again.notes.filter((n) => n.category === "GOOD_TO_KNOW")).toHaveLength(2);
  });

  it("reports no AI when none is saved", async () => {
    expect(await loadBoard(db, userId, NOW)).toMatchObject({
      llm: { status: "NOT_CONFIGURED", lastError: null },
      waiting: 0,
    });
  });
});

describe("loadBoardNotes: Resolvidos (PRD 0002 req. 13)", () => {
  it("adds resolved notes for the main board only, with their lengths", async () => {
    const open = await boardNote({ at: "2026-12-09T10:00:00Z" });
    const done = await boardNote({ status: "DONE", at: "2026-12-08T10:00:00Z" });
    await db.note.update({ where: { id: done.id }, data: { cardChars: 180 } });
    // Its ledger (PRD 0004 req. 13): two analyses, each with its own card, and a flagged one.
    await db.timeSavedEntry.createMany({
      data: [
        { userId, noteId: done.id, day: new Date("2026-12-07"), newChars: 6000, cardChars: 150 },
        { userId, noteId: done.id, day: new Date("2026-12-08"), newChars: 1200, cardChars: 180 },
        {
          userId,
          noteId: done.id,
          day: new Date("2026-12-08"),
          newChars: 0,
          cardChars: 40,
          noTimeData: true,
        },
      ],
    });
    await boardNote({ status: "REJECTED" });
    await boardNote({ status: "EXPIRED" });

    expect((await loadBoardNotes(db, userId)).map((n) => n.id)).toEqual([open.id]);
    const withResolved = await loadBoardNotes(db, userId, undefined, undefined, true);
    expect(withResolved.map((n) => [n.id, n.resolved])).toEqual([
      [open.id, false],
      [done.id, true],
    ]);
    expect(withResolved[1].time).toEqual({
      conversationChars: 7200,
      savedChars: 5850 + 1020,
      cardChars: 180,
    });
  });
});

describe("loadBoardNotes for a custom board (task 9.3)", () => {
  it("returns only the board's pinned notes that are open and not skipped", async () => {
    const board = await db.customBoard.create({
      data: { userId, name: "Mudança", goal: "Acompanhar a mudança", buildState: "READY" },
    });
    const other = await db.customBoard.create({
      data: { userId, name: "Outro", goal: "Outro objetivo qualquer", buildState: "READY" },
    });
    const pin = (boardId: string, threadId: string) =>
      db.customBoardPin.create({
        data: { boardId, threadId, score: 0.8, promptVersion: "board-relevance.v1" },
      });
    const older = await boardNote({ at: "2026-12-08T10:00:00Z" });
    const newer = await boardNote({ category: "DEADLINE", at: "2026-12-09T10:00:00Z" });
    const done = await boardNote({ status: "DONE" });
    const skipped = await boardNote({ category: "SKIPPED" });
    const elsewhere = await boardNote();
    await boardNote(); // not pinned anywhere
    for (const n of [older, newer, done, skipped]) await pin(board.id, n.threadId);
    await pin(other.id, elsewhere.threadId);

    const notes = await loadBoardNotes(db, userId, board.id);
    expect(notes.map((n) => n.id)).toEqual([newer.id, older.id]);
    // The main board still has every open note, pinned or not (PRD req. 47).
    expect(await loadBoardNotes(db, userId)).toHaveLength(4);
    // The page shows only pins inside the saved reading window (PRD 0002 req. 8).
    const fromDec9 = await loadBoardNotes(db, userId, board.id, new Date("2026-12-09T00:00:00Z"));
    expect(fromDec9.map((n) => n.id)).toEqual([newer.id]);
  });
});
