import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type {
  AnalysisState,
  NoteCategory,
  NoteOverride,
  NoteStatus,
} from "@/generated/prisma/client";
import { createLogger } from "@/server/log";
import { localDate, runNoteLifecycle, type LifecycleDeps } from "@/server/notes/lifecycle";
import { createTestDb, resetTestDb } from "./test-db";

const db = createTestDb();
let lines: string[];
let userId: string;
let seq = 0;

// 12 Dec 2026, 01:30 UTC: still the 11th in São Paulo (UTC−3), already the 12th in Lisbon.
const NOW = new Date("2026-12-12T01:30:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);
const date = (iso: string) => new Date(`${iso}T00:00:00Z`);

beforeEach(async () => {
  await resetTestDb(db);
  lines = [];
  const user = await db.user.create({ data: { email: "voce@exemplo.com.br" } });
  userId = user.id;
  await db.settings.create({ data: { userId, timeZone: "America/Sao_Paulo" } });
});
afterAll(() => db.$disconnect());

async function note(
  category: NoteCategory,
  opts: {
    userReplied?: boolean;
    dueDate?: Date | null;
    sortAt?: Date;
    status?: NoteStatus;
    override?: NoteOverride;
    analysisState?: AnalysisState;
  } = {},
) {
  const sortAt = opts.sortAt ?? daysAgo(1);
  const thread = await db.thread.create({
    data: {
      userId,
      gmailThreadId: `t${++seq}`,
      subject: "Assunto",
      messageCount: 1,
      firstMessageAt: sortAt,
      lastMessageAt: sortAt,
      userReplied: opts.userReplied ?? false,
      // A note comes from a finished analysis; PENDING means a newer message waits for one.
      analysisState: opts.analysisState ?? "DONE",
    },
  });
  const created = await db.note.create({
    data: {
      userId,
      threadId: thread.id,
      llmCategory: category,
      category,
      title: "Título",
      summary: "Resumo",
      dueDate: opts.dueDate ?? null,
      status: opts.status ?? "OPEN",
      override: opts.override ?? "NONE",
      sortAt,
    },
  });
  return created.id;
}

const deps = (): LifecycleDeps => ({
  db,
  now: () => NOW,
  log: createLogger({ level: "debug", sink: (line) => void lines.push(line) }),
});
const statusOf = async (id: string) => (await db.note.findUniqueOrThrow({ where: { id } })).status;

describe("localDate", () => {
  it("is the calendar date in the user's time zone", () => {
    expect(localDate(NOW, "America/Sao_Paulo")).toEqual(date("2026-12-11"));
    expect(localDate(NOW, "Europe/Lisbon")).toEqual(date("2026-12-12"));
    expect(localDate(NOW, "Not/AZone")).toEqual(date("2026-12-11")); // default: São Paulo
  });
});

describe("note lifecycle (PRD req. 29)", () => {
  it("expires Needs reply notes once the user replied, and keeps the others", async () => {
    const replied = await note("NEEDS_REPLY", { userReplied: true });
    const waiting = await note("NEEDS_REPLY", { userReplied: false });
    await expect(runNoteLifecycle(userId, deps())).resolves.toEqual({
      replied: 1,
      deadlinePassed: 0,
      oldNews: 0,
      noAnswer: 0,
    });
    expect(await statusOf(replied)).toBe("EXPIRED");
    expect(await statusOf(waiting)).toBe("OPEN");
    expect(await db.note.findUniqueOrThrow({ where: { id: replied } })).toMatchObject({
      statusChangedAt: NOW,
    });
  });

  it("lets a reply that waits for its analysis decide first (PRD 0005 req. 9, D106)", async () => {
    const pending = await note("NEEDS_REPLY", { userReplied: true, analysisState: "PENDING" });
    const awaiting = await note("AWAITING_REPLY", { userReplied: true, sortAt: daysAgo(40) });
    await runNoteLifecycle(userId, deps());
    expect(await statusOf(pending)).toBe("OPEN");
    // An Aguardando resposta note never expires here (D11 changed).
    expect(await statusOf(awaiting)).toBe("OPEN");

    // With the switch off, D11 applies as before.
    await db.settings.update({ where: { userId }, data: { showAwaitingReply: false } });
    await runNoteLifecycle(userId, deps());
    expect(await statusOf(pending)).toBe("EXPIRED");
  });

  it("expires a Deadline more than 1 day past its due date, in the user's time zone", async () => {
    // Today is the 11th in São Paulo.
    const dueNinth = await note("DEADLINE", { dueDate: date("2026-12-09") });
    const dueTenth = await note("DEADLINE", { dueDate: date("2026-12-10") });
    const dueToday = await note("DEADLINE", { dueDate: date("2026-12-11") });
    const noDate = await note("DEADLINE", { dueDate: null });
    await runNoteLifecycle(userId, deps());
    expect(await statusOf(dueNinth)).toBe("EXPIRED");
    expect(await statusOf(dueTenth)).toBe("OPEN"); // passed by less than a full day
    expect(await statusOf(dueToday)).toBe("OPEN");
    expect(await statusOf(noDate)).toBe("OPEN");

    // In Lisbon it's already the 12th, so the 10th has passed by more than a day.
    await db.settings.update({ where: { userId }, data: { timeZone: "Europe/Lisbon" } });
    await runNoteLifecycle(userId, deps());
    expect(await statusOf(dueTenth)).toBe("EXPIRED");
    expect(await statusOf(dueToday)).toBe("OPEN");
  });

  it("expires Good to know after 7 days, except notes the user put back on the board (D21)", async () => {
    const old = await note("GOOD_TO_KNOW", { sortAt: daysAgo(8) });
    const recent = await note("GOOD_TO_KNOW", { sortAt: daysAgo(6) });
    const keptByUser = await note("GOOD_TO_KNOW", {
      sortAt: daysAgo(20),
      override: "SHOULD_BE_ON_BOARD",
    });
    await runNoteLifecycle(userId, deps());
    expect(await statusOf(old)).toBe("EXPIRED");
    expect(await statusOf(recent)).toBe("OPEN");
    expect(await statusOf(keptByUser)).toBe("OPEN");
  });

  it("leaves other categories, done notes and other users alone", async () => {
    const action = await note("NEEDS_ACTION", { userReplied: true, sortAt: daysAgo(30) });
    const skipped = await note("SKIPPED", { userReplied: true, sortAt: daysAgo(30) });
    const done = await note("NEEDS_REPLY", { userReplied: true, status: "DONE" });
    const someoneElse = userId;
    const other = await db.user.create({ data: { email: "outra@exemplo.com.br" } });
    userId = other.id;
    const theirs = await note("NEEDS_REPLY", { userReplied: true });

    await runNoteLifecycle(someoneElse, deps());
    expect(await statusOf(action)).toBe("OPEN");
    expect(await statusOf(skipped)).toBe("OPEN");
    expect(await statusOf(done)).toBe("DONE");
    expect(await statusOf(theirs)).toBe("OPEN");
  });

  it("can run any number of times", async () => {
    await note("NEEDS_REPLY", { userReplied: true });
    await runNoteLifecycle(userId, deps());
    await expect(runNoteLifecycle(userId, deps())).resolves.toEqual({
      replied: 0,
      deadlinePassed: 0,
      oldNews: 0,
      noAnswer: 0,
    });
  });

  describe("Aguardando resposta: 30 days with no reply (PRD 0005 req. 17, D93)", () => {
    async function cycle(
      sentAt: Date,
      opts: { lastNudgeAt?: Date; outcome?: "OPEN" | "BOUNCED" | "ANSWERED" } = {},
    ) {
      const noteId = await note("AWAITING_REPLY", { sortAt: sentAt });
      const { threadId } = await db.note.findUniqueOrThrow({ where: { id: noteId } });
      const row = await db.followUp.create({
        data: {
          userId,
          noteId,
          threadId,
          sentAt,
          lastNudgeAt: opts.lastNudgeAt ?? null,
          waitFor: "aprovação",
          recipientEmail: "ana@exemplo.com.br",
          dueAt: sentAt,
          outcome: opts.outcome ?? "OPEN",
        },
      });
      return { noteId, followUpId: row.id };
    }
    const outcomeOf = async (id: string) =>
      (await db.followUp.findUniqueOrThrow({ where: { id } })).outcome;

    it("closes it as Sem resposta and sets the note DONE", async () => {
      const old = await cycle(daysAgo(31));
      const recent = await cycle(daysAgo(29));
      await expect(runNoteLifecycle(userId, deps())).resolves.toMatchObject({ noAnswer: 1 });
      expect(await outcomeOf(old.followUpId)).toBe("NO_ANSWER");
      expect(await db.followUp.findUniqueOrThrow({ where: { id: old.followUpId } })).toMatchObject({
        closedAt: NOW,
      });
      expect(await db.note.findUniqueOrThrow({ where: { id: old.noteId } })).toMatchObject({
        status: "DONE",
        statusChangedAt: NOW,
        category: "AWAITING_REPLY",
      });
      expect(await outcomeOf(recent.followUpId)).toBe("OPEN");
      expect(await statusOf(recent.noteId)).toBe("OPEN");
    });

    it("counts from the last follow-up: one on day 29 starts the 30 days again", async () => {
      const nudged = await cycle(daysAgo(45), { lastNudgeAt: daysAgo(16) });
      await runNoteLifecycle(userId, deps());
      expect(await outcomeOf(nudged.followUpId)).toBe("OPEN");
      const later = { ...deps(), now: () => new Date(NOW.getTime() + 15 * 24 * 60 * 60 * 1000) };
      await runNoteLifecycle(userId, later);
      expect(await outcomeOf(nudged.followUpId)).toBe("NO_ANSWER");
    });

    it("leaves bounced and answered cycles alone, and never expires the note otherwise", async () => {
      const bounced = await cycle(daysAgo(40), { outcome: "BOUNCED" });
      const answered = await cycle(daysAgo(40), { outcome: "ANSWERED" });
      await runNoteLifecycle(userId, deps());
      expect(await outcomeOf(bounced.followUpId)).toBe("BOUNCED");
      expect(await outcomeOf(answered.followUpId)).toBe("ANSWERED");
      expect(await statusOf(bounced.noteId)).toBe("OPEN");
      expect(await statusOf(answered.noteId)).toBe("OPEN");
    });
  });

  it("logs counts only", async () => {
    await note("NEEDS_REPLY", { userReplied: true });
    await runNoteLifecycle(userId, deps());
    const all = lines.join("\n");
    expect(all).toContain("notes expired");
    expect(all).not.toMatch(/Título|Resumo|Assunto/);
  });
});
