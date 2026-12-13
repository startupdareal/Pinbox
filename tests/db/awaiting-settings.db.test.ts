import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { FollowUpOutcome, NoteStatus } from "@/generated/prisma/client";
import { markAwaitingCandidates, recomputeDueDates } from "@/server/awaiting/settings";
import { applyCategorySwitches } from "@/server/notes/apply-switches";
import { loadBoardNotes } from "@/server/queries/board";
import { updateSettings } from "@/server/settings/update";
import { createTestDb, resetTestDb } from "./test-db";

// PRD 0005 req. 12, 13, 34, D103, D105, D112: the reading window, the wait and the switch.

const db = createTestDb();
const USER_EMAIL = "voce@exemplo.com.br";
const NOW = new Date("2026-12-10T15:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (
    await db.user.create({
      data: { email: USER_EMAIL, settings: { create: { readWindowDays: 7 } } },
    })
  ).id;
});
afterAll(() => db.$disconnect());

/** A thread whose last message is `lastAt`, with a note of `category`. */
async function noteOn(
  category: "AWAITING_REPLY" | "NEEDS_REPLY" | "GOOD_TO_KNOW",
  lastAt: Date,
  opts: { status?: NoteStatus; llmCategory?: "SKIPPED" | "AWAITING_REPLY" | "GOOD_TO_KNOW" } = {},
) {
  const thread = await db.thread.create({
    data: {
      userId,
      gmailThreadId: `t${++seq}`,
      subject: "Assunto",
      messageCount: 1,
      firstMessageAt: lastAt,
      lastMessageAt: lastAt,
      analysisState: "DONE",
    },
  });
  return db.note.create({
    data: {
      userId,
      threadId: thread.id,
      llmCategory: opts.llmCategory ?? category,
      category,
      title: `Nota ${seq}`,
      summary: "Resumo",
      sortAt: lastAt,
      status: opts.status ?? "OPEN",
    },
  });
}

async function cycleOn(
  note: { id: string; threadId: string },
  sentAt: Date,
  opts: { outcome?: FollowUpOutcome; closedAt?: Date; answeredAt?: Date; lastNudgeAt?: Date } = {},
) {
  return db.followUp.create({
    data: {
      userId,
      noteId: note.id,
      threadId: note.threadId,
      sentAt,
      lastNudgeAt: opts.lastNudgeAt ?? null,
      waitFor: "aprovação",
      recipientEmail: "tomas@northwind.example",
      dueAt: sentAt,
      outcome: opts.outcome ?? "OPEN",
      closedAt: opts.closedAt ?? null,
      answeredAt: opts.answeredAt ?? null,
    },
  });
}

const titles = async (showAwaiting = true) =>
  (await loadBoardNotes(db, userId, undefined, daysAgo(7), true, showAwaiting))
    .map((n) => n.title)
    .sort();

describe("the reading window (req. 12, D103)", () => {
  it("shows an open Aguardando post-it whatever its age; others follow the window", async () => {
    const old = await noteOn("AWAITING_REPLY", daysAgo(20));
    await cycleOn(old, daysAgo(20));
    await noteOn("NEEDS_REPLY", daysAgo(20));
    const recent = await noteOn("NEEDS_REPLY", daysAgo(2));
    expect(await titles()).toEqual([old.title, recent.title].sort());
  });

  it("counts a resolved one's window from when the cycle closed or got its reply", async () => {
    const closedLately = await noteOn("AWAITING_REPLY", daysAgo(40), { status: "DONE" });
    await cycleOn(closedLately, daysAgo(40), { outcome: "NO_ANSWER", closedAt: daysAgo(1) });
    const answered = await noteOn("AWAITING_REPLY", daysAgo(10), { status: "DONE" });
    await cycleOn(answered, daysAgo(12), { outcome: "ANSWERED", answeredAt: daysAgo(3) });
    const closedLongAgo = await noteOn("AWAITING_REPLY", daysAgo(40), { status: "DONE" });
    await cycleOn(closedLongAgo, daysAgo(60), { outcome: "NO_ANSWER", closedAt: daysAgo(20) });
    expect(await titles()).toEqual([closedLately.title, answered.title].sort());
  });

  it("hides every Aguardando post-it with the switch off, and moves nothing (req. 34)", async () => {
    const waiting = await noteOn("AWAITING_REPLY", daysAgo(2));
    await cycleOn(waiting, daysAgo(2));
    const other = await noteOn("NEEDS_REPLY", daysAgo(2));
    await updateSettings(db, userId, { showAwaitingReply: false });
    expect(await titles(false)).toEqual([other.title]);
    // Not to Ignorados: the note is as it was.
    expect(await db.note.findUniqueOrThrow({ where: { id: waiting.id } })).toMatchObject({
      category: "AWAITING_REPLY",
      status: "OPEN",
    });
  });
});

describe("the category switches leave these post-its alone (D13 exception, D102, D104)", () => {
  it("keeps a Respondido post-it the AI skipped, and places a reopened one as Para saber", async () => {
    const respondido = await noteOn("AWAITING_REPLY", daysAgo(2), {
      status: "DONE",
      llmCategory: "SKIPPED",
    });
    const reopened = await noteOn("GOOD_TO_KNOW", daysAgo(2), { llmCategory: "AWAITING_REPLY" });
    expect(await applyCategorySwitches(db, userId)).toBe(0);
    await db.settings.update({ where: { userId }, data: { showGoodToKnow: false } });
    await applyCategorySwitches(db, userId);
    expect(await db.note.findUniqueOrThrow({ where: { id: respondido.id } })).toMatchObject({
      category: "AWAITING_REPLY",
    });
    expect(await db.note.findUniqueOrThrow({ where: { id: reopened.id } })).toMatchObject({
      category: "SKIPPED",
      skipReason: "OTHER",
    });
  });
});

describe("the wait (req. 13, D105)", () => {
  it("recomputes every open cycle's due date, and leaves closed ones", async () => {
    // Wednesday 2 Dec 10:00 in São Paulo; a follow-up on Monday 7 Dec 10:00.
    const a = await noteOn("AWAITING_REPLY", daysAgo(3));
    const open = await cycleOn(a, new Date("2026-12-02T13:00:00Z"), {
      lastNudgeAt: new Date("2026-12-07T13:00:00Z"),
    });
    const b = await noteOn("AWAITING_REPLY", daysAgo(3), { status: "DONE" });
    const closed = await cycleOn(b, new Date("2026-12-02T13:00:00Z"), {
      outcome: "CLOSED_BY_USER",
      closedAt: daysAgo(1),
    });
    await updateSettings(db, userId, { followUpAfterBusinessDays: 5 });
    // Monday + 5 business days = the next Monday, 14 Dec, 10:00.
    expect((await db.followUp.findUniqueOrThrow({ where: { id: open.id } })).dueAt).toEqual(
      new Date("2026-12-14T13:00:00Z"),
    );
    expect((await db.followUp.findUniqueOrThrow({ where: { id: closed.id } })).dueAt).toEqual(
      new Date("2026-12-02T13:00:00Z"),
    );
    expect(await recomputeDueDates(db, userId)).toBe(1);
  });
});

describe("switching back on (D112)", () => {
  async function threadWith(
    messages: { at: Date; fromUser: boolean; to?: string; auto?: boolean }[],
    opts: { analysisState?: "DONE" | "NOT_NEEDED"; rejected?: boolean } = {},
  ) {
    const last = messages.at(-1)!.at;
    const thread = await db.thread.create({
      data: {
        userId,
        gmailThreadId: `t${++seq}`,
        subject: "Assunto",
        messageCount: messages.length,
        firstMessageAt: messages[0].at,
        lastMessageAt: last,
        analysisState: opts.analysisState ?? "NOT_NEEDED",
        messages: {
          create: messages.map((m, i) => ({
            userId,
            gmailMessageId: `t${seq}-m${i}`,
            sentAt: m.at,
            fromEmail: m.fromUser ? USER_EMAIL : "ana@empresa.example",
            toAddresses: [
              { name: null, email: m.fromUser ? (m.to ?? "ana@empresa.example") : USER_EMAIL },
            ],
            isFromUser: m.fromUser,
            isAutoReply: m.auto ?? false,
          })),
        },
      },
    });
    if (opts.rejected) {
      await db.note.create({
        data: {
          userId,
          threadId: thread.id,
          llmCategory: "NEEDS_REPLY",
          category: "NEEDS_REPLY",
          title: "Rejeitada",
          summary: "Resumo",
          sortAt: last,
          status: "REJECTED",
        },
      });
    }
    return thread.id;
  }
  const stateOf = async (id: string) =>
    (await db.thread.findUniqueOrThrow({ where: { id } })).analysisState;

  it("marks the threads whose last real message is the user's, inside the window", async () => {
    const sent = await threadWith([{ at: daysAgo(2), fromUser: true }]);
    const withOoo = await threadWith(
      [
        { at: daysAgo(3), fromUser: false },
        { at: daysAgo(2), fromUser: true },
        { at: daysAgo(1), fromUser: false, auto: true },
      ],
      { analysisState: "DONE" },
    );
    const theirs = await threadWith([{ at: daysAgo(2), fromUser: false }], {
      analysisState: "DONE",
    });
    const old = await threadWith([{ at: daysAgo(20), fromUser: true }]);
    const robot = await threadWith([
      { at: daysAgo(2), fromUser: true, to: "noreply@banco.example" },
    ]);
    const rejected = await threadWith([{ at: daysAgo(2), fromUser: true }], { rejected: true });

    await updateSettings(db, userId, { showAwaitingReply: false });
    const on = await updateSettings(db, userId, { showAwaitingReply: true });
    expect(on).toMatchObject({ ok: true, awaitingSwitchedOn: true });
    expect(await markAwaitingCandidates(db, userId, USER_EMAIL, NOW)).toBe(2);

    expect(await stateOf(sent)).toBe("PENDING");
    expect(await stateOf(withOoo)).toBe("PENDING");
    expect(await stateOf(theirs)).toBe("DONE");
    expect(await stateOf(old)).toBe("NOT_NEEDED");
    expect(await stateOf(robot)).toBe("NOT_NEEDED");
    expect(await stateOf(rejected)).toBe("NOT_NEEDED");
  });

  it("skips a thread whose cycle is already open, and reports no switch when it was on", async () => {
    const threadId = await threadWith([{ at: daysAgo(2), fromUser: true }], {
      analysisState: "DONE",
    });
    const note = await db.note.create({
      data: {
        userId,
        threadId,
        llmCategory: "AWAITING_REPLY",
        category: "AWAITING_REPLY",
        title: "Aguardando",
        summary: "Resumo",
        sortAt: daysAgo(2),
      },
    });
    await cycleOn(note, daysAgo(2));
    await expect(updateSettings(db, userId, { showAwaitingReply: true })).resolves.toMatchObject({
      awaitingSwitchedOn: false,
    });
    expect(await markAwaitingCandidates(db, userId, USER_EMAIL, NOW)).toBe(0);
    // Without the cycle it would have been marked.
    await db.followUp.deleteMany();
    expect(await markAwaitingCandidates(db, userId, USER_EMAIL, NOW)).toBe(1);
  });
});
