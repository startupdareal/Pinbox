import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { FeedbackKind, NoteCategory } from "@/generated/prisma/client";
import { markDone, rejectNote } from "@/server/notes/feedback";
import { loadStats } from "@/server/queries/stats";
import { createTestDb, resetTestDb } from "./test-db";

// Stats for nerds (PRD 0002 §4.5; task 6.2): SQL aggregates by local day and llmCategory.

const db = createTestDb();
const TZ = "America/Sao_Paulo"; // UTC−3
const TODAY = "2026-12-11";
const NOW = new Date("2026-12-11T18:00:00Z"); // 15:00 in São Paulo
let userId: string;
let seq = 0;

beforeEach(async () => {
  await resetTestDb(db);
  userId = (await db.user.create({ data: { email: "voce@exemplo.com.br" } })).id;
});
afterAll(() => db.$disconnect());

async function thread(owner = userId) {
  const at = new Date("2026-12-01T12:00:00Z");
  return db.thread.create({
    data: {
      userId: owner,
      gmailThreadId: `t${++seq}`,
      subject: `Assunto ${seq}`,
      messageCount: 1,
      firstMessageAt: at,
      lastMessageAt: at,
    },
  });
}

async function note(
  llmCategory: NoteCategory,
  createdAt: string,
  threadChars: number,
  cardChars = 0,
  opts: { owner?: string; category?: NoteCategory } = {},
) {
  const owner = opts.owner ?? userId;
  const t = await thread(owner);
  return db.note.create({
    data: {
      userId: owner,
      threadId: t.id,
      llmCategory,
      category: opts.category ?? llmCategory,
      title: "Título",
      summary: "Resumo",
      sortAt: new Date(createdAt),
      createdAt: new Date(createdAt),
      threadChars,
      cardChars,
      status: "OPEN",
    },
  });
}

async function feedback(kind: FeedbackKind, createdAt: string) {
  await db.feedbackEvent.create({
    data: {
      userId,
      kind,
      category: "NEEDS_REPLY",
      reasons: kind === "REJECTED" ? ["BAD_SUMMARY"] : [],
      createdAt: new Date(createdAt),
    },
  });
}

async function call(
  purpose: "CLASSIFY" | "DAILY_SUMMARY",
  createdAt: string,
  tokens: [number, number],
  latencyMs: number,
  threadId: string | null,
) {
  await db.llmCall.create({
    data: {
      userId,
      threadId,
      purpose,
      provider: "ANTHROPIC",
      model: "claude-sonnet-5-5",
      tokensIn: tokens[0],
      tokensOut: tokens[1],
      latencyMs,
      ok: true,
      createdAt: new Date(createdAt),
    },
  });
}

describe("loadStats: Visão geral", () => {
  it("adds up time saved by local day and the AI's category (D42)", async () => {
    // 1166 × 2 + 100 chars, card 100: 2 minutes. Created on Dec 10 local time.
    await note("NEEDS_REPLY", "2026-12-10T15:00:00Z", 1166 * 2 + 100, 100);
    // A D13 switch moved it to Skipped on the board; Stats still counts the AI's category.
    await note("DEADLINE", "2026-12-11T12:00:00Z", 1166 + 50, 50, { category: "SKIPPED" });
    // Ignorados count their whole conversation (no card to subtract); one from before v2
    // has no measure and counts 0 (D35).
    await note("SKIPPED", "2026-12-09T12:00:00Z", 1166 * 4, 300);
    await note("SKIPPED", "2026-12-09T13:00:00Z", 0);
    // 02:00 UTC on Dec 5 is Dec 4 in São Paulo: outside the 7 days.
    await note("NEEDS_REPLY", "2026-12-05T02:00:00Z", 99999);
    // Someone else's.
    const other = (await db.user.create({ data: { email: "outra@exemplo.com" } })).id;
    await note("NEEDS_REPLY", "2026-12-10T15:00:00Z", 99999, 0, { owner: other });

    const { overview } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.range).toEqual({ from: "2026-12-05", to: TODAY, bucket: "day", days: 7 });
    expect(overview.timeSaved.postIts).toBe(2);
    expect(overview.timeSaved.skipped).toBe(2);
    expect(overview.timeSaved.charsNotRead).toBe(1166 * 7);
    expect(overview.timeSaved.bySource).toEqual({
      SKIPPED: 4,
      NEEDS_REPLY: 2,
      NEEDS_ACTION: 0,
      DEADLINE: 1,
      GOOD_TO_KNOW: 0,
    });
    expect(overview.timeSaved.totalMinutes).toBe(7);
    expect(overview.timeSaved.buckets).toHaveLength(7);
    expect(overview.timeSaved.buckets.find((b) => b.start === "2026-12-10")?.minutes).toBe(2);
  });

  it("counts every post-it once, whatever its status: resolving or rejecting adds nothing", async () => {
    // Three 1-minute post-its created on Dec 10.
    const open = await note("NEEDS_REPLY", "2026-12-10T15:00:00Z", 1166);
    const done = await note("NEEDS_REPLY", "2026-12-10T15:00:00Z", 1166);
    const rejected = await note("NEEDS_ACTION", "2026-12-10T15:00:00Z", 1166);
    const before = (await loadStats(db, userId, "7", TZ, NOW)).overview.timeSaved;
    expect(before.postIts).toBe(3);
    expect(before.totalMinutes).toBeCloseTo(3);

    // The ✓ and "Onde erramos?" today: the total and its day stay the same.
    expect((await markDone(db, userId, done.id, NOW)).ok).toBe(true);
    expect((await rejectNote(db, userId, rejected.id, ["BAD_SUMMARY"], NOW)).ok).toBe(true);
    const after = (await loadStats(db, userId, "7", TZ, NOW)).overview.timeSaved;
    expect(after).toEqual(before);
    expect(after.buckets.find((b) => b.start === "2026-12-10")?.minutes).toBeCloseTo(3);
    expect(after.buckets.find((b) => b.start === TODAY)?.minutes).toBe(0);
    expect(open.status).toBe("OPEN");
  });

  it("counts the 30 days and, from the first sync, weeks", async () => {
    await db.googleAccount.create({
      data: {
        userId,
        googleSub: "sub",
        email: "voce@exemplo.com.br",
        scope: "x",
        firstSyncStartedAt: new Date("2026-11-03T12:00:00Z"),
      },
    });
    await note("GOOD_TO_KNOW", "2026-11-04T12:00:00Z", 1166 + 10, 10);
    await note("GOOD_TO_KNOW", "2026-12-10T12:00:00Z", 1166 + 10, 10);

    const thirty = await loadStats(db, userId, "30", TZ, NOW);
    expect(thirty.overview.timeSaved.postIts).toBe(1);

    const all = await loadStats(db, userId, "tudo", TZ, NOW);
    expect(all.overview.range.from).toBe("2026-11-03");
    expect(all.overview.range.bucket).toBe("week");
    expect(all.overview.timeSaved.buckets[0]).toEqual({ start: "2026-11-02", minutes: 1 });
    expect(all.overview.timeSaved.buckets.at(-1)).toEqual({ start: "2026-12-07", minutes: 1 });
    expect(all.overview.timeSaved.postIts).toBe(2);
  });

  it("sums tokens and the mean classify time per conversation (D44)", async () => {
    const a = await thread();
    const b = await thread();
    await call("CLASSIFY", "2026-12-10T12:00:00Z", [1000, 50], 2000, a.id);
    await call("CLASSIFY", "2026-12-10T12:01:00Z", [1000, 50], 1000, a.id); // the retry
    await call("CLASSIFY", "2026-12-11T12:00:00Z", [500, 20], 1800, b.id);
    await call("DAILY_SUMMARY", "2026-12-11T11:00:00Z", [300, 80], 9000, null);
    await call("CLASSIFY", "2026-11-01T12:00:00Z", [7777, 7777], 7777, b.id); // too old

    const { overview } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.tokensIn).toBe(2800);
    expect(overview.tokensOut).toBe(200);
    expect(overview.meanLatencyMs).toBe(2400); // (2000 + 1000 + 1800) ÷ 2 threads
  });

  it("has no mean time without calls, and no model without a connection", async () => {
    const { overview } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.meanLatencyMs).toBeNull();
    expect(overview.model).toBeNull();
    expect(overview.timeSaved.totalMinutes).toBe(0);
  });

  it("shows the connected model's name", async () => {
    await db.llmConnection.create({
      data: { userId, provider: "ANTHROPIC", model: "claude-sonnet-5-5", status: "CONNECTED" },
    });
    expect((await loadStats(db, userId, "7", TZ, NOW)).overview.model).toBe("claude-sonnet-5-5");
  });

  it("counts rejections (old ones too) and 'Deveria estar no quadro' by the click's day (D43)", async () => {
    await feedback("REJECTED", "2026-12-10T12:00:00Z");
    await feedback("NOT_IMPORTANT", "2026-12-09T12:00:00Z");
    await feedback("SHOULD_BE_ON_BOARD", "2026-12-11T12:00:00Z");
    await feedback("DONE", "2026-12-11T12:00:00Z");
    await feedback("REJECTED", "2026-11-01T12:00:00Z"); // outside
    const { overview } = await loadStats(db, userId, "7", TZ, NOW);
    expect(overview.rejected).toBe(2);
    expect(overview.shouldBeOnBoard).toBe(1);
  });
});

describe("loadStats: Rejeitados (task 7.1)", () => {
  it("lists the period's rejections newest first, with titles, reasons and old ones", async () => {
    const replied = await note("NEEDS_REPLY", "2026-12-08T12:00:00Z", 2000, 100);
    await db.note.update({ where: { id: replied.id }, data: { title: "Reunião com a Priya" } });
    await note("NEEDS_REPLY", "2026-12-08T13:00:00Z", 2000, 100);
    await note("DEADLINE", "2026-12-09T12:00:00Z", 2000, 100);
    await db.feedbackEvent.createMany({
      data: [
        {
          userId,
          threadId: replied.threadId,
          kind: "REJECTED",
          category: "NEEDS_REPLY",
          reasons: ["WRONG_CATEGORY", "BAD_SUMMARY"],
          createdAt: new Date("2026-12-11T17:30:00Z"),
        },
        // Its thread was deleted: no title, no link.
        {
          userId,
          threadId: null,
          kind: "REJECTED",
          category: "DEADLINE",
          reasons: ["OUT_OF_PERIOD"],
          createdAt: new Date("2026-12-10T12:00:00Z"),
        },
        {
          userId,
          kind: "NOT_IMPORTANT",
          category: "NEEDS_REPLY",
          createdAt: new Date("2026-12-09T12:00:00Z"),
        },
        {
          userId,
          kind: "DONE",
          category: "NEEDS_REPLY",
          createdAt: new Date("2026-12-10T12:00:00Z"),
        },
        {
          userId,
          kind: "REJECTED",
          category: "NEEDS_REPLY",
          reasons: ["BAD_SUMMARY"],
          createdAt: new Date("2026-11-01T12:00:00Z"), // before the period
        },
      ],
    });

    const { rejections, now } = await loadStats(db, userId, "7", TZ, NOW);
    expect(now).toBe(NOW.toISOString());
    expect(rejections.total).toBe(3);
    expect(rejections.legacy).toBe(1);
    expect(rejections.postIts).toBe(3);
    expect(rejections.reasonCounts).toEqual({
      WRONG_CATEGORY: 1,
      BAD_SUMMARY: 1,
      OUT_OF_PERIOD: 1,
    });
    expect(rejections.byCategory.NEEDS_REPLY).toEqual({ rejected: 2, postIts: 2 });
    expect(rejections.byCategory.DEADLINE).toEqual({ rejected: 1, postIts: 1 });
    expect(
      rejections.recent.map((r) => [r.title, r.reasons, r.legacy, r.threadId !== null]),
    ).toEqual([
      ["Reunião com a Priya", ["WRONG_CATEGORY", "BAD_SUMMARY"], false, true],
      [null, ["OUT_OF_PERIOD"], false, false],
      [null, [], true, false],
    ]);
    expect(rejections.recent[0].at).toBe("2026-12-11T17:30:00.000Z");
  });
});
