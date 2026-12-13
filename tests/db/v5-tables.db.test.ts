import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, resetTestDb } from "./test-db";

// Task 1.2 of tasks-0005: FollowUp and FollowUpNudge (PRD 0005 req. 2, D96–D98), the two
// Settings fields (req. 3) and the message flags (D100).

const db = createTestDb();
const at = new Date("2026-12-03T14:00:00Z");
let userId: string;
let threadId: string;
let noteId: string;

async function makeThread(gmailThreadId: string) {
  const thread = await db.thread.create({
    data: {
      userId,
      gmailThreadId,
      subject: "Proposta de renovação",
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
    },
  });
  const note = await db.note.create({
    data: {
      userId,
      threadId: thread.id,
      llmCategory: "AWAITING_REPLY",
      category: "AWAITING_REPLY",
      title: "Proposta de renovação enviada à Northwind",
      summary: "Você mandou a proposta para o Tomás em 03/12.",
      sortAt: at,
    },
  });
  return { threadId: thread.id, noteId: note.id };
}

const followUp = (ids: { threadId: string; noteId: string }) =>
  db.followUp.create({
    data: {
      userId,
      ...ids,
      sentAt: at,
      waitFor: "aprovação da proposta",
      recipientName: "Tomás Ibarra",
      recipientCompany: "Northwind",
      recipientEmail: "tomas@northwind.example",
      dueAt: new Date("2026-12-08T14:00:00Z"),
    },
  });

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
  ({ threadId, noteId } = await makeThread("g1"));
});
afterAll(() => db.$disconnect());

describe("FollowUp", () => {
  it("starts open, with no follow-ups yet", async () => {
    const cycle = await followUp({ threadId, noteId });
    expect(cycle).toMatchObject({
      outcome: "OPEN",
      nudgesInThread: 0,
      nudgesOffChannel: 0,
      lastNudgeAt: null,
      autoReplyAt: null,
      bouncedAt: null,
      answeredAt: null,
      closedAt: null,
    });
  });

  it("keeps its follow-ups in order, and they go with it", async () => {
    const cycle = await followUp({ threadId, noteId });
    await db.followUpNudge.createMany({
      data: [
        { followUpId: cycle.id, at: new Date("2026-12-09T10:00:00Z"), offChannel: false },
        { followUpId: cycle.id, at: new Date("2026-12-05T10:00:00Z"), offChannel: true },
      ],
    });
    const nudges = await db.followUpNudge.findMany({
      where: { followUpId: cycle.id },
      orderBy: { at: "asc" },
    });
    expect(nudges.map((n) => n.offChannel)).toEqual([true, false]);

    await db.followUp.delete({ where: { id: cycle.id } });
    expect(await db.followUpNudge.count()).toBe(0);
  });

  it("goes with its note, its thread and its user, and only those", async () => {
    const other = await makeThread("g2");
    const third = await makeThread("g3");
    for (const ids of [{ threadId, noteId }, other, third]) {
      const cycle = await followUp(ids);
      await db.followUpNudge.create({ data: { followUpId: cycle.id, at, offChannel: false } });
    }

    await db.note.delete({ where: { id: noteId } });
    expect(await db.followUp.count()).toBe(2);

    // A thread deleted in Gmail takes its note and the note's cycles (D20).
    await db.thread.delete({ where: { id: other.threadId } });
    expect(await db.followUp.count()).toBe(1);

    await db.user.delete({ where: { id: userId } });
    expect(await db.followUp.count()).toBe(0);
    expect(await db.followUpNudge.count()).toBe(0);
  });
});

describe("Settings for Aguardando resposta", () => {
  it("is on, with a 3-business-day wait, by default (D89)", async () => {
    const settings = await db.settings.create({ data: { userId } });
    expect(settings).toMatchObject({ showAwaitingReply: true, followUpAfterBusinessDays: 3 });
  });

  it("accepts only 2, 3, 5 or 7 business days", async () => {
    await db.settings.create({ data: { userId } });
    for (const days of [2, 3, 5, 7]) {
      await db.settings.update({ where: { userId }, data: { followUpAfterBusinessDays: days } });
    }
    for (const days of [0, 4, 30]) {
      await expect(
        db.settings.update({ where: { userId }, data: { followUpAfterBusinessDays: days } }),
      ).rejects.toThrow(/settings_follow_up_after_business_days_check/);
    }
  });
});

describe("MessageMeta flags (D100)", () => {
  it("are false unless the sync sets them", async () => {
    const message = await db.messageMeta.create({
      data: {
        userId,
        threadId,
        gmailMessageId: "m1",
        sentAt: at,
        fromEmail: "mailer-daemon@googlemail.com",
        labelIds: [],
        isFromUser: false,
        attachmentNames: [],
      },
    });
    expect(message).toMatchObject({ isAutoReply: false, isBounce: false });
    const bounce = await db.messageMeta.update({
      where: { id: message.id },
      data: { isBounce: true },
    });
    expect(bounce.isBounce).toBe(true);
  });
});
